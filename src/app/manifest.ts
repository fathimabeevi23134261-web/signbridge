import type { MetadataRoute } from "next";

// Lets phones "Add to Home screen" and open SignBridge full screen like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SignBridge – Bridging Communication Together",
    short_name: "SignBridge",
    description: "Two-way sign language communication and practice: sign to text, text and speech to sign.",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f6f7ff",
    theme_color: "#3a2bb8",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
