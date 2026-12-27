/** The page's own data, which Next.js sites send as JSON strings inside self.__next_f.push(...). */
export function nextFlightText(html: string): string {
  let out = "";
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    try {
      out += JSON.parse(m[1]) as string;
    } catch {
      // skip a piece that isn't plain JSON
    }
  }
  return out;
}
