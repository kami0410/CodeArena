export function fileURLToPath(u) { return decodeURIComponent(new URL(String(u)).pathname); }
export function pathToFileURL(p) { return new URL(p, self.location.origin); }
export const URL_ = URL;
export default { fileURLToPath, pathToFileURL };
