import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The bottom-left corner of the home page belongs to the account prompt.
  devIndicators: { position: "bottom-right" },
  partialPrefetching: true,
  // The PDF library reads its own data files from disk, so it is left as a plain Node package.
  serverExternalPackages: ["pdfkit"],
  // The book's PDFs are drawn from the photographs and the fonts, read from disk when asked for.
  outputFileTracingIncludes: {
    "/api/book/pdf": ["./public/photos/*.jpg", "./src/features/book/fonts/*.ttf"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
