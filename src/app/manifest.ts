import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: "DeltaPro", short_name: "DeltaPro", description: "People, pay and shifts for global teams.",
        start_url: "/dashboard", display: "standalone", background_color: "#0a0e1a", theme_color: "#0a0e1a",
        icons: [
            { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
            { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
    };
}
