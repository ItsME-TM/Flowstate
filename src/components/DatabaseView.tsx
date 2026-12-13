"use client";

import React, { useMemo, useState } from "react";
import {
  LayoutList,
  Columns3,
  Table2,
  CalendarDays,
  Filter,
  ArrowUpDown,
  Layers,
  Plus,
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Flag,
} from "lucide-react";
import { useFlowState } from "@/context/FlowStateContext";
import { TaskItem } from "@/components/TaskItem";
import { cn } from "@/lib/utils";
import { useVisualViewportStyle, scrollFocusedIntoView, shouldAutoFocus } from "@/lib/useVisualViewport";
import {
  DatabaseViewType,
  Task,
  TaskStatus,
  PropertyDef,
  PropertyType,
  Project,
} from "@/types/flowstate";
import { getTaskStatus, formatFriendlyDate, getFormattedDate } from "@/lib/storage";
import { Portal } from "@/components/Portal";

type SortKey = "due" | "priority" | "title" | "created";
type GroupKey = "none" | "status" | "project" | "priority" | "tag";

const STATUS_META: Record<TaskStatus, { label: string; dot: string }> = {
  todo: { label: "To do", dot: "bg-neutral-400" },
  "in-progress": { label: "In progress", dot: "bg-blue-400" },
  done: { label: "Done", dot: "bg-emerald-400" },
};
const STATUS_ORDER: TaskStatus[] = ["todo", "in-progress", "done"];

const VIEWS: Array<{ id: DatabaseViewType; label: string; icon: React.ElementType }> = [
  { id: "list", label: "List", icon: LayoutList },
  { id: "board", label: "Board", icon: Columns3 },
  { id: "table", label: "Table", icon: Table2 },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
];

const PRIORITY_COLOR: Record<number, string> = {
  1: "text-red-500",
  2: "text-amber-500",
  3: "text-blue-400",
  4: "text-neutral-500",
};

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors whitespace-nowrap",
        active
          ? "bg-red-500/15 border-red-500/60 text-red-300"
          : "bg-neutral-900 border-neutral-800 text-neutral-400 hover:border-neutral-700"
      )}
    >
      {children}
    </button>
  );
}

export function DatabaseView() {
  const {
    tasks,
    projects,
    propertyDefs,
    toggleTaskComplete,
    openTaskDetail,
    startFocusSession,
    deleteTask,
    setTaskStatus,
    setTaskProperty,
    updateTask,
    addPropertyDef,
    deletePropertyDef,
    setAddTaskOpen,
  } = useFlowState();

  const [view, setView] = useState<DatabaseViewType>("list");
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState<null | "filter" | "sort" | "group">(null);
  const [statusFilter, setStatusFilter] = useState<TaskStatus[]>([]);
  const [projectFilter, setProjectFilter] = useState<string[]>([]);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [priorityFilter, setPriorityFilter] = useState<number[]>([]);
  const [sortKey, setSortKey] = useState<SortKey>("due");
  const [sortDesc, setSortDesc] = useState(false);
  const [groupKey, setGroupKey] = useState<GroupKey>("status");
  const [propModal, setPropModal] = useState(false);

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const allTags = useMemo(
    () => Array.from(new Set(tasks.flatMap((t) => t.tags || []))).sort(),
    [tasks]
  );

  const toggleIn = <T,>(arr: T[], v: T, set: (a: T[]) => void) =>
    set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  const activeFilterCount =
    statusFilter.length + projectFilter.length + tagFilter.length + priorityFilter.length;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = tasks.filter((t) => {
      if (q && !t.title.toLowerCase().includes(q) && !(t.tags || []).some((g) => g.toLowerCase().includes(q)))
        return false;
      if (statusFilter.length && !statusFilter.includes(getTaskStatus(t))) return false;
      if (projectFilter.length && !projectFilter.includes(t.projectId)) return false;
      if (priorityFilter.length && !priorityFilter.includes(t.priority)) return false;
      if (tagFilter.length && !(t.tags || []).some((g) => tagFilter.includes(g))) return false;
      return true;
    });
    const dir = sortDesc ? -1 : 1;
    return filtered.sort((a, b) => {
      switch (sortKey) {
        case "title":
          return a.title.localeCompare(b.title) * dir;
        case "priority":
          return (a.priority - b.priority) * dir;
        case "created":
          return a.createdAt.localeCompare(b.createdAt) * dir;
        default:
          return ((a.dueDate || "9999").localeCompare(b.dueDate || "9999")) * dir;
      }
    });
  }, [tasks, query, statusFilter, projectFilter, priorityFilter, tagFilter, sortKey, sortDesc]);

  // Build groups for list/board
  const groups = useMemo(() => {
    const out: Array<{ key: string; label: string; color?: string; status?: TaskStatus; items: Task[] }> = [];
    const effective: GroupKey = view === "board" && groupKey === "none" ? "status" : groupKey;
    if (effective === "none") {
      out.push({ key: "all", label: "All tasks", items: visible });
    } else if (effective === "status") {
      STATUS_ORDER.forEach((s) =>
        out.push({ key: s, label: STATUS_META[s].label, status: s, items: visible.filter((t) => getTaskStatus(t) === s) })
      );
    } else if (effective === "project") {
      projects.forEach((p) =>
        out.push({ key: p.id, label: p.name, color: p.color, items: visible.filter((t) => t.projectId === p.id) })
      );
    } else if (effective === "priority") {
      [1, 2, 3, 4].forEach((p) =>
        out.push({ key: "p" + p, label: "Priority " + p, items: visible.filter((t) => t.priority === p) })
      );
    } else {
      allTags.forEach((tag) =>
        out.push({ key: "tag-" + tag, label: "#" + tag, items: visible.filter((t) => (t.tags || []).includes(tag)) })
      );
      out.push({ key: "untagged", label: "No tag", items: visible.filter((t) => !(t.tags || []).length) });
    }
    return view === "board" ? out : out.filter((g) => g.items.length > 0);
  }, [visible, groupKey, view, projects, allTags]);

  const boardIsStatus = (view === "board" && (groupKey === "status" || groupKey === "none"));

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 w-full">
      {/* Header */}
      <div className="px-4 pt-1 pb-2 w-full max-w-5xl mx-auto min-w-0">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h1 className="text-xl font-extrabold text-white tracking-tight truncate">Tasks database</h1>
          <button
            type="button"
            onClick={() => setAddTaskOpen(true)}
            className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-red-500 text-white text-xs font-bold flex-shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> New
          </button>
        </div>

        {/* View tabs */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
          {VIEWS.map((v) => {
            const Icon = v.icon;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setView(v.id)}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors flex-shrink-0",
                  view === v.id ? "bg-neutral-800 text-white" : "text-neutral-400 hover:text-white"
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                {v.label}
              </button>
            );
          })}
        </div>

        {/* Toolbar */}
        <div className="flex items-center gap-2 mt-2 min-w-0">
          <div className="flex-1 min-w-0 flex items-center gap-2 bg-neutral-900 border border-neutral-800 rounded-full px-3 py-1.5">
            <Search className="w-3.5 h-3.5 text-neutral-500 flex-shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tasks or tags"
              className="flex-1 min-w-0 bg-transparent text-xs text-white placeholder-neutral-500 outline-none select-text"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear search">
                <X className="w-3.5 h-3.5 text-neutral-500" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setPanel(panel === "filter" ? null : "filter")}
            className={cn(
              "relative p-2 rounded-full border flex-shrink-0",
              panel === "filter" || activeFilterCount ? "bg-red-500/15 border-red-500/60 text-red-300" : "bg-neutral-900 border-neutral-800 text-neutral-400"
            )}
            aria-label="Filter"
          >
            <Filter className="w-4 h-4" />
            {activeFilterCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setPanel(panel === "sort" ? null : "sort")}
            className={cn(
              "p-2 rounded-full border flex-shrink-0",
              panel === "sort" ? "bg-red-500/15 border-red-500/60 text-red-300" : "bg-neutral-900 border-neutral-800 text-neutral-400"
            )}
            aria-label="Sort"
          >
            <ArrowUpDown className="w-4 h-4" />
          </button>
          {(view === "list" || view === "board") && (
            <button
              type="button"
              onClick={() => setPanel(panel === "group" ? null : "group")}
              className={cn(
                "p-2 rounded-full border flex-shrink-0",
                panel === "group" ? "bg-red-500/15 border-red-500/60 text-red-300" : "bg-neutral-900 border-neutral-800 text-neutral-400"
              )}
              aria-label="Group by"
            >
              <Layers className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Panels */}
        {panel === "filter" && (
          <div className="mt-2 p-3 rounded-2xl bg-neutral-900/80 border border-neutral-800 space-y-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 mb-1.5">Status</p>
              <div className="flex flex-wrap gap-1.5">
                {STATUS_ORDER.map((s) => (
                  <Chip key={s} active={statusFilter.includes(s)} onClick={() => toggleIn(statusFilter, s, setStatusFilter)}>
                    {STATUS_META[s].label}
                  </Chip>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 mb-1.5">Project</p>
              <div className="flex flex-wrap gap-1.5">
                {projects.map((p) => (
                  <Chip key={p.id} active={projectFilter.includes(p.id)} onClick={() => toggleIn(projectFilter, p.id, setProjectFilter)}>
                    {p.icon ? p.icon + " " : ""}{p.name}
                  </Chip>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 mb-1.5">Priority</p>
              <div className="flex flex-wrap gap-1.5">
                {[1, 2, 3, 4].map((p) => (
                  <Chip key={p} active={priorityFilter.includes(p)} onClick={() => toggleIn(priorityFilter, p, setPriorityFilter)}>
                    P{p}
                  </Chip>
                ))}
              </div>
            </div>
            {allTags.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 mb-1.5">Tags</p>
                <div className="flex flex-wrap gap-1.5">
                  {allTags.map((g) => (
                    <Chip key={g} active={tagFilter.includes(g)} onClick={() => toggleIn(tagFilter, g, setTagFilter)}>
                      #{g}
                    </Chip>
                  ))}
                </div>
              </div>
            )}
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter([]);
                  setProjectFilter([]);
                  setPriorityFilter([]);
                  setTagFilter([]);
                }}
                className="text-[11px] text-red-400 font-semibold"
              >
                Clear all filters
              </button>
            )}
          </div>
        )}

        {panel === "sort" && (
          <div className="mt-2 p-3 rounded-2xl bg-neutral-900/80 border border-neutral-800 flex flex-wrap items-center gap-1.5">
            {([
              ["due", "Due date"],
              ["priority", "Priority"],
              ["title", "Title"],
              ["created", "Created"],
            ] as Array<[SortKey, string]>).map(([k, label]) => (
              <Chip key={k} active={sortKey === k} onClick={() => setSortKey(k)}>
                {label}
              </Chip>
            ))}
            <button
              type="button"
              onClick={() => setSortDesc((d) => !d)}
              className="ml-auto px-2.5 py-1 rounded-full text-[11px] font-semibold bg-neutral-800 text-white"
            >
              {sortDesc ? "Descending" : "Ascending"}
            </button>
          </div>
        )}

        {panel === "group" && (
          <div className="mt-2 p-3 rounded-2xl bg-neutral-900/80 border border-neutral-800 flex flex-wrap gap-1.5">
            {([
              ["none", "None"],
              ["status", "Status"],
              ["project", "Project"],
              ["priority", "Priority"],
              ["tag", "Tag"],
            ] as Array<[GroupKey, string]>).map(([k, label]) => (
              <Chip key={k} active={groupKey === k} onClick={() => setGroupKey(k)}>
                {label}
              </Chip>
            ))}
          </div>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain pb-40 min-w-0">
        {view === "list" && (
          <div className="px-4 w-full max-w-3xl mx-auto space-y-5">
            {groups.length === 0 && <EmptyState />}
            {groups.map((g) => (
              <section key={g.key}>
                <GroupHeader label={g.label} color={g.color} dot={g.status ? STATUS_META[g.status].dot : undefined} count={g.items.length} />
                <div className="rounded-2xl overflow-hidden bg-neutral-900/40 border border-neutral-800/80">
                  {g.items.map((t) => (
                    <TaskItem
                      key={t.id}
                      task={t}
                      project={projectMap.get(t.projectId)}
                      onToggle={() => toggleTaskComplete(t.id)}
                      onPress={() => openTaskDetail(t.id)}
                      onStartFocus={() => startFocusSession(t.id)}
                      onDelete={() => deleteTask(t.id)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        {view === "board" && (
          <div className="flex gap-3 overflow-x-auto px-4 pb-2 snap-x snap-mandatory">
            {groups.map((g) => (
              <div
                key={g.key}
                onDragOver={(e) => boardIsStatus && e.preventDefault()}
                onDrop={(e) => {
                  if (!boardIsStatus || !g.status) return;
                  const id = e.dataTransfer.getData("text/plain");
                  if (id) setTaskStatus(id, g.status);
                }}
                className="w-[78vw] sm:w-72 flex-shrink-0 snap-start rounded-2xl bg-neutral-900/50 border border-neutral-800 p-2.5 flex flex-col max-h-full"
              >
                <GroupHeader label={g.label} color={g.color} dot={g.status ? STATUS_META[g.status].dot : undefined} count={g.items.length} />
                <div className="space-y-2">
                  {g.items.map((t) => (
                    <BoardCard
                      key={t.id}
                      task={t}
                      project={projectMap.get(t.projectId)}
                      onOpen={() => openTaskDetail(t.id)}
                      onStatus={(s) => setTaskStatus(t.id, s)}
                    />
                  ))}
                  {g.items.length === 0 && <p className="text-[11px] text-neutral-600 px-1 py-3">Nothing here</p>}
                </div>
              </div>
            ))}
          </div>
        )}

        {view === "table" && (
          <TableView
            tasks={visible}
            projects={projects}
            propertyDefs={propertyDefs}
            onOpen={openTaskDetail}
            onUpdate={updateTask}
            onStatus={setTaskStatus}
            onProp={setTaskProperty}
            onAddProp={() => setPropModal(true)}
            onDeleteProp={deletePropertyDef}
          />
        )}

        {view === "calendar" && (
          <MonthCalendar tasks={visible} projectMap={projectMap} onOpen={openTaskDetail} />
        )}
      </div>

      {propModal && (
        <PropertyModal
          onClose={() => setPropModal(false)}
          onCreate={(name, type, options) => {
            addPropertyDef(name, type, options);
            setPropModal(false);
          }}
        />
      )}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="text-center py-16">
      <p className="text-sm font-semibold text-white">No tasks match</p>
      <p className="text-xs text-neutral-500 mt-1">Adjust your search or filters.</p>
    </div>
  );
}

function GroupHeader({ label, color, dot, count }: { label: string; color?: string; dot?: string; count: number }) {
  return (
    <div className="flex items-center gap-2 mb-2 px-1 min-w-0">
      {color ? (
        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
      ) : dot ? (
        <span className={cn("w-2 h-2 rounded-full flex-shrink-0", dot)} />
      ) : null}
      <span className="text-xs font-bold text-white truncate">{label}</span>
      <span className="text-[11px] text-neutral-500 flex-shrink-0">{count}</span>
    </div>
  );
}

function BoardCard({
  task,
  project,
  onOpen,
  onStatus,
}: {
  task: Task;
  project?: Project;
  onOpen: () => void;
  onStatus: (s: TaskStatus) => void;
}) {
  const status = getTaskStatus(task);
  return (
    <div
      draggable
      onDragStart={(e) => e.dataTransfer.setData("text/plain", task.id)}
      onClick={onOpen}
      className="rounded-xl bg-neutral-900 border border-neutral-800 hover:border-neutral-700 p-3 cursor-pointer min-w-0"
    >
      <p className={cn("text-xs font-semibold text-white break-words", status === "done" && "line-through text-neutral-500")}>
        {task.title}
      </p>
      <div className="flex flex-wrap items-center gap-1.5 mt-2">
        {project && (
          <span className="flex items-center gap-1 text-[10px] text-neutral-400 max-w-full">
            <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: project.color }} />
            <span className="truncate max-w-[100px]">{project.name}</span>
          </span>
        )}
        {task.dueDate && <span className="text-[10px] text-neutral-500">{formatFriendlyDate(task.dueDate)}</span>}
        <Flag className={cn("w-3 h-3", PRIORITY_COLOR[task.priority || 4])} />
        {(task.tags || []).map((g) => (
          <span key={g} className="px-1.5 py-0.5 rounded-full bg-neutral-800 text-[10px] text-neutral-300">
            #{g}
          </span>
        ))}
      </div>
      {/* Status quick-switch for touch devices (no drag needed) */}
      <div className="flex gap-1 mt-2.5" onClick={(e) => e.stopPropagation()}>
        {STATUS_ORDER.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onStatus(s)}
            className={cn(
              "flex-1 py-1 rounded-lg text-[10px] font-semibold border transition-colors truncate px-1",
              status === s
                ? "bg-neutral-800 border-neutral-600 text-white"
                : "border-neutral-800 text-neutral-500 hover:text-neutral-300"
            )}
          >
            {STATUS_META[s].label}
          </button>
        ))}
      </div>
    </div>
  );
}

function TableView({
  tasks,
  projects,
  propertyDefs,
  onOpen,
  onUpdate,
  onStatus,
  onProp,
  onAddProp,
  onDeleteProp,
}: {
  tasks: Task[];
  projects: Project[];
  propertyDefs: PropertyDef[];
  onOpen: (id: string) => void;
  onUpdate: (id: string, u: Partial<Task>) => void;
  onStatus: (id: string, s: TaskStatus) => void;
  onProp: (taskId: string, propId: string, v: string | number | boolean | null) => void;
  onAddProp: () => void;
  onDeleteProp: (id: string) => void;
}) {
  const cell = "px-3 py-2 text-xs border-b border-neutral-800/80 align-middle whitespace-nowrap";
  const input =
    "bg-transparent outline-none text-xs text-white w-full min-w-[80px] select-text focus:bg-neutral-900 rounded px-1 py-0.5";
  return (
    <div className="px-4 w-full max-w-5xl mx-auto">
      <div className="overflow-x-auto rounded-2xl border border-neutral-800 bg-neutral-900/40">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-neutral-500 bg-neutral-900/80">
              <th className={cn(cell, "sticky left-0 z-10 bg-neutral-900 min-w-[160px]")}>Title</th>
              <th className={cell}>Status</th>
              <th className={cell}>Project</th>
              <th className={cell}>Priority</th>
              <th className={cell}>Due</th>
              <th className={cell}>Tags</th>
              {propertyDefs.map((d) => (
                <th key={d.id} className={cell}>
                  <span className="inline-flex items-center gap-1">
                    {d.name}
                    <button
                      type="button"
                      onClick={() => onDeleteProp(d.id)}
                      className="text-neutral-600 hover:text-red-400"
                      aria-label={"Delete property " + d.name}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                </th>
              ))}
              <th className={cell}>
                <button
                  type="button"
                  onClick={onAddProp}
                  className="inline-flex items-center gap-1 text-neutral-400 hover:text-white normal-case"
                >
                  <Plus className="w-3 h-3" /> Property
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t.id} className="hover:bg-neutral-900/60">
                <td className={cn(cell, "sticky left-0 z-10 bg-neutral-950 max-w-[200px]")}>
                  <button
                    type="button"
                    onClick={() => onOpen(t.id)}
                    className={cn(
                      "text-left font-semibold truncate max-w-[180px] block",
                      t.isCompleted ? "line-through text-neutral-500" : "text-white"
                    )}
                  >
                    {t.title}
                  </button>
                </td>
                <td className={cell}>
                  <select
                    value={getTaskStatus(t)}
                    onChange={(e) => onStatus(t.id, e.target.value as TaskStatus)}
                    className="bg-neutral-900 border border-neutral-800 rounded-lg text-xs text-white px-1.5 py-1 outline-none"
                  >
                    {STATUS_ORDER.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_META[s].label}
                      </option>
                    ))}
                  </select>
                </td>
                <td className={cell}>
                  <select
                    value={t.projectId}
                    onChange={(e) => onUpdate(t.id, { projectId: e.target.value })}
                    className="bg-neutral-900 border border-neutral-800 rounded-lg text-xs text-white px-1.5 py-1 outline-none max-w-[140px]"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className={cell}>
                  <select
                    value={t.priority}
                    onChange={(e) => onUpdate(t.id, { priority: Number(e.target.value) as Task["priority"] })}
                    className="bg-neutral-900 border border-neutral-800 rounded-lg text-xs text-white px-1.5 py-1 outline-none"
                  >
                    {[1, 2, 3, 4].map((p) => (
                      <option key={p} value={p}>
                        P{p}
                      </option>
                    ))}
                  </select>
                </td>
                <td className={cell}>
                  <input
                    type="date"
                    value={t.dueDate || ""}
                    onChange={(e) => onUpdate(t.id, { dueDate: e.target.value })}
                    className="bg-transparent text-xs text-white font-mono outline-none"
                  />
                </td>
                <td className={cell}>
                  <input
                    defaultValue={(t.tags || []).join(", ")}
                    key={(t.tags || []).join(",")}
                    onBlur={(e) =>
                      onUpdate(t.id, {
                        tags: e.target.value
                          .split(",")
                          .map((x) => x.trim().replace(/^#/, ""))
                          .filter(Boolean),
                      })
                    }
                    placeholder="tag, tag"
                    className={input}
                  />
                </td>
                {propertyDefs.map((d) => (
                  <td key={d.id} className={cell}>
                    <PropertyEditor def={d} value={t.properties?.[d.id] ?? null} onChange={(v) => onProp(t.id, d.id, v)} />
                  </td>
                ))}
                <td className={cell} />
              </tr>
            ))}
            {tasks.length === 0 && (
              <tr>
                <td colSpan={7 + propertyDefs.length} className="px-3 py-10 text-center text-xs text-neutral-500">
                  No tasks match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PropertyEditor({
  def,
  value,
  onChange,
}: {
  def: PropertyDef;
  value: string | number | boolean | null;
  onChange: (v: string | number | boolean | null) => void;
}) {
  const base =
    "bg-neutral-900 border border-neutral-800 rounded-lg text-xs text-white px-2 py-1 outline-none focus:border-red-500 min-w-0 select-text";
  if (def.type === "checkbox") {
    return (
      <input
        type="checkbox"
        checked={value === true}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 accent-red-500"
      />
    );
  }
  if (def.type === "select") {
    return (
      <select value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || null)} className={base}>
        <option value="">-</option>
        {(def.options || []).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  if (def.type === "number") {
    return (
      <input
        type="number"
        value={typeof value === "number" ? value : ""}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        className={cn(base, "w-24")}
      />
    );
  }
  if (def.type === "date") {
    return (
      <input
        type="date"
        value={typeof value === "string" ? value : ""}
        onChange={(e) => onChange(e.target.value || null)}
        className={cn(base, "font-mono")}
      />
    );
  }
  return (
    <input
      type="text"
      value={typeof value === "string" ? value : ""}
      onChange={(e) => onChange(e.target.value || null)}
      className={cn(base, "w-full")}
    />
  );
}

export function PropertyModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (name: string, type: PropertyType, options?: string[]) => void;
}) {
  const [name, setName] = useState("");
  const [type, setType] = useState<PropertyType>("text");
  const [options, setOptions] = useState("");
  const types: PropertyType[] = ["text", "number", "select", "date", "checkbox"];
  const vvStyle = useVisualViewportStyle(true);
  return (
    <Portal>
    <div
      className="fixed inset-0 z-[60] bg-black/70 flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:pt-0 backdrop-blur-md"
      style={vvStyle}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onFocusCapture={scrollFocusedIntoView}
        className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] shadow-2xl max-h-full overflow-y-auto overscroll-contain"
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-bold text-white">New property</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full text-neutral-400 hover:bg-neutral-800" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <input
          autoFocus={shouldAutoFocus()}
          name="property-label"
          autoComplete="off"
          data-1p-ignore
          data-lpignore="true"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Property name"
          className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-base sm:text-xs text-white outline-none focus:border-red-500 mb-3 select-text"
        />
        <div className="flex flex-wrap gap-1.5 mb-3">
          {types.map((t) => (
            <Chip key={t} active={type === t} onClick={() => setType(t)}>
              {t}
            </Chip>
          ))}
        </div>
        {type === "select" && (
          <input
            value={options}
            onChange={(e) => setOptions(e.target.value)}
            placeholder="Options, comma separated"
            name="property-options"
            autoComplete="off"
            className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-base sm:text-xs text-white outline-none focus:border-red-500 mb-3 select-text"
          />
        )}
        <button
          type="button"
          disabled={!name.trim()}
          onClick={() =>
            onCreate(
              name,
              type,
              type === "select"
                ? options.split(",").map((o) => o.trim()).filter(Boolean)
                : undefined
            )
          }
          className="w-full py-2.5 rounded-2xl bg-red-500 disabled:opacity-40 text-white text-xs font-bold"
        >
          Create property
        </button>
      </div>
    </div>
    </Portal>
  );
}

function MonthCalendar({
  tasks,
  projectMap,
  onOpen,
}: {
  tasks: Task[];
  projectMap: Map<string, Project>;
  onOpen: (id: string) => void;
}) {
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selected, setSelected] = useState<string>(getFormattedDate(0));

  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  const cells = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const startOffset = first.getDay();
    const daysInMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
    const out: Array<{ key: string; day: number } | null> = [];
    for (let i = 0; i < startOffset; i++) out.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      out.push({ key: fmt(new Date(cursor.getFullYear(), cursor.getMonth(), d)), day: d });
    }
    return out;
  }, [cursor]);

  const byDate = useMemo(() => {
    const m = new Map<string, Task[]>();
    tasks.forEach((t) => {
      if (!t.dueDate) return;
      m.set(t.dueDate, [...(m.get(t.dueDate) || []), t]);
    });
    return m;
  }, [tasks]);

  const today = getFormattedDate(0);
  const selectedTasks = byDate.get(selected) || [];

  return (
    <div className="px-4 w-full max-w-3xl mx-auto">
      <div className="flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
          className="p-2 rounded-full hover:bg-neutral-800 text-neutral-300"
          aria-label="Previous month"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="text-sm font-bold text-white">
          {cursor.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
        </span>
        <button
          type="button"
          onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
          className="p-2 rounded-full hover:bg-neutral-800 text-neutral-300"
          aria-label="Next month"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center mb-1">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
          <span key={i} className="text-[10px] font-semibold text-neutral-500">
            {d}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((c, i) =>
          c ? (
            <button
              key={c.key}
              type="button"
              onClick={() => setSelected(c.key)}
              className={cn(
                "aspect-square min-w-0 rounded-xl border flex flex-col items-center justify-center gap-0.5 transition-colors",
                selected === c.key ? "border-red-500 bg-red-500/10" : "border-neutral-800 bg-neutral-900/50 hover:border-neutral-700",
                c.key === today && "ring-1 ring-red-500/40"
              )}
            >
              <span className={cn("text-xs font-semibold", c.key === today ? "text-red-400" : "text-white")}>{c.day}</span>
              {(byDate.get(c.key) || []).length > 0 && (
                <span className="flex gap-0.5">
                  {(byDate.get(c.key) || []).slice(0, 3).map((t) => (
                    <span
                      key={t.id}
                      className="w-1 h-1 rounded-full"
                      style={{ backgroundColor: projectMap.get(t.projectId)?.color || "#8E8E93" }}
                    />
                  ))}
                </span>
              )}
            </button>
          ) : (
            <span key={"e" + i} />
          )
        )}
      </div>

      <div className="mt-5">
        <p className="text-xs font-bold text-white mb-2">{formatFriendlyDate(selected)}</p>
        {selectedTasks.length === 0 ? (
          <p className="text-xs text-neutral-600">No tasks due.</p>
        ) : (
          <div className="space-y-1.5">
            {selectedTasks.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onOpen(t.id)}
                className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl bg-neutral-900/70 border border-neutral-800 text-left min-w-0"
              >
                <span
                  className="w-2 h-2 rounded-full flex-shrink-0"
                  style={{ backgroundColor: projectMap.get(t.projectId)?.color || "#8E8E93" }}
                />
                <span className={cn("text-xs font-medium truncate", t.isCompleted ? "line-through text-neutral-500" : "text-white")}>
                  {t.title}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
