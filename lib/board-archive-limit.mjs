// The largest board archive gtmworks takes, and the room its multipart form takes beside it (#2162). The install's
// gateway holds a body up to 51m (scripts/install-nginx.conf), and the middleware passes a body up to the limit in
// next.config.mjs; both must be above this one, so a 40 MiB archive reaches the handler whole.
export const boardArchiveLimit = 40 * 1024 * 1024;
export const boardArchiveFormRoom = 64 * 1024;
