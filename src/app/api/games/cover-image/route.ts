import { isAllowedCoverUrl } from "@/lib/gameCovers";
import { proxyCoverImage } from "@/lib/coverProxy";

// Passes a game cover through from Steam or Wikipedia, so the browser can save its own copy
// (src/lib/coverCache.ts). Only Steam's and Wikipedia's image hosts are allowed, and only images.

export async function GET(request: Request) {
  return proxyCoverImage(request, isAllowedCoverUrl);
}
