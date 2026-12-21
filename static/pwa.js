if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("/service-worker.js").catch(error => console.warn("PWA:", error));
}
window.pipelineAudioFormat = function (mime) {
    if (mime.includes("mp4")) return "m4a";
    if (mime.includes("ogg")) return "ogg";
    if (mime.includes("wav")) return "wav";
    if (mime.includes("mpeg")) return "mp3";
    return "webm";
};
window.pipelineRecorder = function (stream) {
    if (typeof MediaRecorder === "undefined") throw new Error("Registrazione audio non disponibile");
    const types = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"];
    const mimeType = types.find(type => MediaRecorder.isTypeSupported(type));
    return mimeType ? new MediaRecorder(stream, {mimeType}) : new MediaRecorder(stream);
};