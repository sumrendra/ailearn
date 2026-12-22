import type { NextConfig } from "next";

/** Lessons from the old curriculum that now live inside a new topic. */
const LLM_LESSONS = ["what-is-an-llm", "transformer-architecture", "tokenization-sampling-temperature", "attention-mechanism", "context-windows"];

/** Sections of the old app that were retired in the 2026 redesign; they all redirect home.
 *  Browsers remember these for good, so a new page can never use one of these addresses (hence /interview-prep). */
const RETIRED = ["dashboard", "learn", "lessons", "flashcards", "quiz", "tutor", "interview", "notes", "challenge", "map", "search", "settings", "preview"];

const nextConfig: NextConfig = {
  output: "standalone",
  async redirects() {
    return [
      // TCF Canada moved to its own app (tcf.sumrendra.com): keep old bookmarks working.
      { source: "/tcf", destination: "https://tcf.sumrendra.com", permanent: true },
      { source: "/tcf/:path*", destination: "https://tcf.sumrendra.com/:path*", permanent: true },

      // Old curriculum → new topics.
      { source: "/learn/kafka-essentials", destination: "/kafka", permanent: true },
      { source: "/lessons/:slug(kafka-.*)", destination: "/kafka", permanent: true },
      { source: "/learn/llm-foundations", destination: "/llm-internals", permanent: true },
      ...LLM_LESSONS.map((slug) => ({ source: `/lessons/${slug}`, destination: "/llm-internals", permanent: true })),
      { source: "/learn/kubernetes-infra", destination: "/kubernetes", permanent: true },
      { source: "/lessons/:slug(k8s-.*)", destination: "/kubernetes", permanent: true },

      // Everything else from the old app → home.
      ...RETIRED.flatMap((section) => [
        { source: `/${section}`, destination: "/", permanent: true },
        { source: `/${section}/:path*`, destination: "/", permanent: true },
      ]),
    ];
  },
};

export default nextConfig;
