import type { MetadataRoute } from "next";

// Lets phones "Add to Home screen" and open SignBridge full screen like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SignBridge",
    short_name: "SignBridge",
    description: "Two-way sign language communication and practice: sign to text, text and speech to sign.",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0b1216",
    theme_color: "#0b1216",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
