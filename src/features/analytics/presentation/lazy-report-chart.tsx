"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import styles from "./report.module.css";

// Recharts is about 110 KB of script that the daily chart alone needs. The plot box has a fixed
// height, so the placeholder reserves the same space (no layout shift) and the library is fetched
// only once the box is near the viewport. The daily table below the chart carries the same data.
const DailyViewsChart = dynamic(
  () => import("./report-chart").then((module) => module.DailyViewsChart),
  { ssr: false, loading: () => <div className={styles.plot} data-chart="loading" /> },
);

export function LazyDailyViewsChart({
  days,
  locale,
}: {
  days: { day: string; views: number }[];
  locale: "en" | "es";
}) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = box.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setNear(true);
        observer.disconnect();
      },
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  if (near) return <DailyViewsChart days={days} locale={locale} />;
  return <div ref={box} className={styles.plot} data-chart="idle" />;
}
