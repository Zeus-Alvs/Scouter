import { Suspense } from "react";
import { KanbanBoard } from "@/components/kanban/KanbanBoard";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl space-y-4">
          <div className="h-10 w-64 animate-pulse rounded bg-slate-200" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {[1, 2, 3, 4].map((col) => (
              <div key={col} className="h-96 animate-pulse rounded-lg bg-slate-200" />
            ))}
          </div>
        </div>
      }
    >
      <KanbanBoard />
    </Suspense>
  );
}
