/** @type {import('next').NextConfig} */
const nextConfig = {
  // Fully static: there is no server, because the files must never leave the browser.
  output: "export",
  images: { unoptimized: true },
};
export default nextConfig;
