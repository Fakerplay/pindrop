import { Innertube, Platform } from "youtubei.js";
import { getQuickJS } from "quickjs-emscripten";
import { youtubeId } from "./links";
import type { PinResult } from "./pinterest";

// YouTube's player transforms run in an isolated WASM VM, with no Node/network
// bindings and bounded time/memory. Never evaluate remote player code in Node.
Platform.shim.eval = async (data) => {
  const QuickJS = await getQuickJS();
  const vm = QuickJS.newContext();
  const deadline = Date.now() + 2000;
  vm.runtime.setMemoryLimit(32 * 1024 * 1024);
  vm.runtime.setMaxStackSize(1024 * 1024);
  vm.runtime.setInterruptHandler(() => Date.now() > deadline);
  try {
    const result = vm.evalCode(`(function(){${data.output}\n})()`);
    if (result.error) { result.error.dispose(); throw new Error("Unable to read this video's playback format."); }
    try { return vm.dump(result.value); } finally { result.value.dispose(); }
  } finally { vm.dispose(); }
};

let client: Promise<Innertube> | undefined;
function getClient() {
  if (!client) client = Innertube.create({
    fetch: (input, init) => fetch(input, { ...init, signal: init?.signal || AbortSignal.timeout(20000) }),
  }).catch(error => { client = undefined; throw error; });
  return client;
}

export async function getYouTubeStreams(raw: string) {
  const id = youtubeId(raw);
  if (!id) throw new Error("Use a YouTube video or Shorts link. Playlists and channels aren't supported.");
  const yt = await getClient();
  const info = await yt.getBasicInfo(id, { client: "ANDROID" });
  if (info.basic_info.is_live) throw new Error("Live streams aren't supported. Try a finished video.");
  if (info.playability_status?.status !== "OK") throw new Error("This video isn't publicly available for download. Try another public video.");
  if ((info.basic_info.duration || 0) > 1200) throw new Error("This video is longer than the current 20-minute download limit.");
  const formats = [...(info.streaming_data?.formats || []), ...(info.streaming_data?.adaptive_formats || [])].filter(f => !f.drm_families?.length && (f.url || f.signature_cipher || f.cipher));
  const video = formats.filter(f => f.has_video && f.mime_type.startsWith("video/mp4") && /avc1/.test(f.mime_type) && (f.height || 0) <= 1080).sort((a, b) => (b.height || 0) - (a.height || 0))[0];
  const audio = video?.has_audio ? undefined : formats.filter(f => f.has_audio && !f.has_video && f.mime_type.startsWith("audio/mp4")).sort((a, b) => b.bitrate - a.bitrate)[0];
  if (!video || (!video.has_audio && !audio)) throw new Error("This video has no supported MP4 with sound. Try another video.");
  async function decipher(format: typeof video) {
    const url = await format.decipher(yt.session.player);
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".googlevideo.com")) throw new Error("Unsupported video source.");
    return url;
  }
  const videoUrl = await decipher(video);
  const audioUrl = audio ? await decipher(audio) : undefined;
  return { id, info, video, videoUrl, audioUrl };
}

export async function getYouTubeVideo(raw: string): Promise<PinResult> {
  const { id, info, video, videoUrl, audioUrl } = await getYouTubeStreams(raw);
  for (const source of [videoUrl, audioUrl].filter(Boolean) as string[]) {
    const response = await fetch(source, { headers: { Range: "bytes=0-0" }, redirect: "error", signal: AbortSignal.timeout(15000) });
    await response.body?.cancel();
    if (!response.ok) throw new Error("YouTube is refusing this download from the server. Try again later.");
  }
  return {
    pinId: `yt-${id}`, title: info.basic_info.title || "YouTube video",
    thumbnail: info.basic_info.thumbnail?.[0]?.url,
    link: `https://www.youtube.com/watch?v=${id}`,
    clips: [{ url: `/api/youtube/download?id=${id}&inline=1`, width: video.width, height: video.height, duration: (info.basic_info.duration || 0) * 1000 }],
  };
}
