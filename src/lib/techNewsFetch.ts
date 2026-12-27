// Reads every tech news source and ranks the week's stories. Shared by the Tech tab and the morning Telegram message.
import { TECH_SOURCES, parseTechSource, rankTech, techSourceUrl, type TechStory } from "@/lib/techNews";

const UA = { "User-Agent": "Mozilla/5.0 (compatible; FlowState/1.0)", Accept: "*/*" };

export async function fetchTechNews(now: number, revalidateSeconds: number): Promise<{ stories: TechStory[]; quiet: string[] }> {
  const quiet: string[] = [];
  const lists = await Promise.all(
    TECH_SOURCES.map(async (source) => {
      let stories: TechStory[] = [];
      try {
        const res = await fetch(techSourceUrl(source, now), { headers: UA, next: { revalidate: revalidateSeconds } });
        if (res.ok) stories = parseTechSource(await res.text(), source);
      } catch {
        // Counted as quiet below.
      }
      // A source that changed its page goes quiet; this line is how that shows up in Vercel's logs.
      if (stories.length === 0) {
        quiet.push(source.name);
        console.warn("tech source gave nothing", source.name);
      }
      return stories;
    })
  );
  return { stories: rankTech(lists.flat(), now), quiet };
}
