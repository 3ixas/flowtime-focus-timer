import type { MetadataRoute } from "next";

// The DESIGN.md `bg` token (light). The manifest takes one colour; the
// theme-color meta tags in the layout give the dark scheme its own.
const BG = "#ece9e4";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Flowtime",
    short_name: "Flowtime",
    description:
      "An honest Flowtime timer, a calm Focus log and insight into your own rhythm.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // The Dock app's File and Dock menus (DESIGN.md, Mac). The timer acts on
    // `action` once, where the state has that action.
    shortcuts: [
      { name: "Start Focus", url: "/?action=start-focus" },
      { name: "End Focus", url: "/?action=end-focus" },
    ],
    background_color: BG,
    theme_color: BG,
    icons: [
      { src: "/icon", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
