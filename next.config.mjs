/** @type {import("next").NextConfig} */
export default { reactStrictMode: true, outputFileTracingIncludes: { "/api/youtube/download": ["./node_modules/ffmpeg-static/ffmpeg"] }, serverExternalPackages: ["ffmpeg-static", "youtubei.js", "quickjs-emscripten", "quickjs-emscripten-core", "@jitl/quickjs-wasmfile-debug-sync", "@jitl/quickjs-wasmfile-release-sync"] };
