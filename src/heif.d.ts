declare module 'libheif-js/wasm-bundle' {
  interface HeifImage { get_width(): number; get_height(): number; display(d: ImageData, done: (r: ImageData | null) => void): void; free?(): void }
  const lib: { HeifDecoder: new () => { decode(b: Uint8Array): HeifImage[] } }; export default lib;
}
