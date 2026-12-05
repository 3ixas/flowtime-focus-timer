import { appIcon } from "./app-icon";

// iPhone Home Screen and the Mac Dock app.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return appIcon(size.width);
}
