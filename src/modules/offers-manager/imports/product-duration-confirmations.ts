import { createHash } from 'node:crypto';
// Producto confirmó el 01/12/2026 que estos intervalos incluyen noches de vuelo.
// Solo la combinación exacta de texto comercial y fechas queda confirmada.
const confirmed = new Set([
  "2add381d8eb0bd1698fdd4b2418bff405f226697014ba757842b89d382172a6c",
  "2c3f279a7874c2f445e590dfd9accada4ed2c80d04b0d7d762c149aef23b4e51",
  "c78879186ef11c8b4a7e273bf27b74e11b2d97f08691644cac0553640c05d3b1",
  "3d349c30dd095c78159bf5c4a4f44976d49e1029e16772d602ab8bd2ecf1f2f2",
  "3a2ac626b80a3ad5c68e4d88755c1c3d51d2a718697dfcbf873f5b866ec06ead",
  "09bd39a902463a7f18adb7b86b38c69fc96546335ae7d329d77cb1826d89cdf0",
  "4bbbac07cb72faf019ea62cbd2f6892db86554ec3240508edebab650214e80ae",
  "f541892049d392aa06ae3d389d28d3a000b346c09e7b42ca28dfb5326dcd3b30",
  "6b696294e9ad33a78f5bfd36c0f0e94a1d637e58b134a999f71a32c2e76c4a76"
]);
export function confirmedTravelDuration(signature: string): boolean {
  return confirmed.has(createHash('sha256').update(signature).digest('hex'));
}
