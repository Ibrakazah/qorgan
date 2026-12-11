import { MotionConfig } from "framer-motion";
import { Suspense, lazy, useEffect, useState } from "react";

// Each page is its own chunk: the landing does not ship the demo, and the other way round.
const SheenLanding = lazy(() => import("./landing/SheenLanding"));
const SummitLanding = lazy(() => import("./landing/SummitLanding"));
const OnwardLanding = lazy(() => import("./landing/OnwardLanding"));
const TealLanding = lazy(() => import("./landing/Landing"));
const DemoPage = lazy(() => import("./demo/DemoPage"));

type Route = "home" | "demo" | "summit" | "onward" | "teal";

// Hash routing: FastAPI serves one file; in-page anchors (#agenda, #faq) keep working on the landing.
const route = (): Route =>
  window.location.hash.startsWith("#/demo")
    ? "demo"
    : window.location.hash.startsWith("#/summit")
      ? "summit"
      : window.location.hash.startsWith("#/onward")
      ? "onward"
      : window.location.hash.startsWith("#/teal")
        ? "teal"
        : "home";

const TITLES: Record<Route, string> = {
  home: "Qorgan — щит от переводов под диктовку мошенников",
  demo: "Qorgan — живое демо",
  summit: "Qorgan — вариант на Summit Teams",
  onward: "Qorgan — вариант на Onward",
  teal: "Qorgan — вариант на Teal Treasury",
};

export default function App() {
  const [page, setPage] = useState<Route>(route);
  useEffect(() => {
    const onHash = () => {
      const next = route();
      setPage((prev) => {
        if (prev !== next) window.scrollTo({ top: 0 });
        return next;
      });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    document.title = TITLES[page];
  }, [page]);

  return (
    <MotionConfig reducedMotion="user">
      <Suspense fallback={<div className="grid min-h-svh place-items-center text-muted">Загрузка…</div>}>
        {page === "demo" ? (
          <DemoPage />
        ) : page === "summit" ? (
          <SummitLanding />
        ) : page === "onward" ? (
          <OnwardLanding />
        ) : page === "teal" ? (
          <TealLanding />
        ) : (
          <SheenLanding />
        )}
      </Suspense>
    </MotionConfig>
  );
}
