import Image from "next/image";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  LayoutDashboard,
  Building2,
  ListChecks,
  ClipboardCheck,
  Megaphone,
  Contact,
  MessagesSquare,
  CalendarDays,
  GraduationCap,
  ChartColumn,
  FileChartColumn,
  Bot,
  Workflow,
  IdCard,
  Users,
  Blocks,
  Settings,
  LifeBuoy,
  Folder,
  MessagesSquare as Community,
  PanelLeft,
  Search,
  Bell,
  Lock,
  ChevronRight,
  ChevronDown,
  CheckCheck,
  X,
  type LucideIcon,
} from "lucide-react";
import { locked } from "./memberships";
import type { Data } from "./workspace";

type Item = [string, LucideIcon, string?];
type Group = [string, Item[]];
const overview: Item = ["Overview", LayoutDashboard, "Overview"];
const leads: Item = ["Parent Leads", Contact, "Parent Leads"],
  chat: Item = ["Conversations", MessagesSquare, "Conversations"],
  enrollment: Item = ["Enrollments", GraduationCap, "Enrollments"],
  analytics: Item = ["Analytics", ChartColumn, "Analytics"],
  reports: Item = ["Reports", FileChartColumn, "Reports"],
  settings: Item = ["Settings", Settings, "Settings"],
  help: Item = ["Help & Support", LifeBuoy, "Help & Support"];
const agency: Group[] = [
  [
    "Workspace",
    [
      overview,
      ["Childcare Centres", Building2, "Centres"],
      ["Client Onboarding", ClipboardCheck, "Onboarding"],
      ["Growth Action Plans", ListChecks, "Action plans"],
    ],
  ],
  [
    "Growth",
    [
      ["Campaigns", Megaphone, "Campaigns"],
      leads,
      chat,
      ["Tours & Appointments", CalendarDays, "Tours & Appointments"],
      enrollment,
      ["Agency Acquisition", Building2, "Agency Acquisition"],
    ],
  ],
  [
    "Intelligence",
    [
      analytics,
      reports,
      ["AI Assistants", Bot, "AI Assistants"],
      ["Automations", Workflow, "Automations"],
    ],
  ],
  [
    "Management",
    [
      ["Memberships", IdCard, "Membership"],
      ["Team Management", Users, "Team Management"],
      ["Documents", Folder, "Documents"],
      ["Integrations", Blocks, "Integrations"],
      settings,
    ],
  ],
  ["Support", [help]],
];
const owner: Group[] = [
  [
    "Workspace",
    [
      overview,
      ["My Tasks", ListChecks, "Action plans"],
      ["Onboarding", ClipboardCheck, "Onboarding"],
    ],
  ],
  [
    "Business Growth",
    [
      leads,
      chat,
      ["Facility Tours", CalendarDays, "Facility Tours"],
      enrollment,
      ["Marketing", Megaphone, "Marketing"],
    ],
  ],
  [
    "Intelligence",
    [
      analytics,
      reports,
      ["AI Assistant", Bot, "AI Assistant"],
      ["Automations", Workflow, "Automations"],
    ],
  ],
  [
    "Management",
    [
      ["Documents", Folder, "Documents"],
      ["My Team", Users, "My Team"],
      ["Membership", IdCard, "Membership"],
      settings,
    ],
  ],
  [
    "Community & Support",
    [["Skool Community", Community, "Skool Community"], help],
  ],
];
export type Me = {
  brand_name: string | null;
  logo: string | null;
  accent: string | null;
  name: string;
  appearance: string;
  muted: string[];
  email: boolean;
  mail_available: boolean;
  community: string | null;
  upgrade: string | null;
  active: boolean;
  enabled: string[];
  role: string;
  reports: boolean;
};
export type Notice = {
  parent_lead: string | null;
  id: string;
  category: string;
  message: string;
  task: string | null;
  centre: string;
  created: string;
  seen: string | null;
};
export type Report = {
  id: string;
  name: string;
  total: number;
  completed: number;
  awaiting: number;
  overdue: number;
};
export const categories = [
  "Follow-up",
  "Integration failure",
  "Enrollment target",
  "Assigned",
  "Submitted",
  "Approved",
  "Changes requested",
  "Overdue",
  "Enrollment",
  "Membership",
  "Tour",
  "Campaign",
  "Conversation",
  "Parent inquiry",
];
export function Frame({
  d,
  view,
  selected,
  navigate,
  exit,
  children,
  templates,
  read,
}: {
  d: Data;
  view: string;
  selected: string;
  navigate: (v: string, id?: string, task?: string) => void;
  exit: ReactNode;
  children: ReactNode;
  templates: () => void;
  read: (id?: string) => Promise<boolean>;
}) {
  const [collapsed, toggle] = useState(false),
    [panel, set] = useState(""),
    [query, search] = useState(""),
    [category, filter] = useState("");
  const drawer = useRef<HTMLElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!collapsed || !matchMedia("(max-width: 900px)").matches) return;
    const button = trigger.current,
      side = drawer.current;
    if (!side) return;
    const resize = () => {
      if (window.innerWidth > 900) toggle(false);
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        toggle(false);
        return;
      }
      if (e.key !== "Tab") return;
      const items = side.querySelectorAll<HTMLButtonElement>(
        "button:not(:disabled)",
      );
      const first = items[0],
        last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      }
      if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    side.querySelector("button")?.focus();
    document.addEventListener("keydown", keys);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("keydown", keys);
      window.removeEventListener("resize", resize);
      button?.focus();
    };
  }, [collapsed]);
  const dialog = useRef<HTMLDialogElement>(null);
  const admin = d.role === "admin",
    agencyUser = admin || d.role === "agent",
    me = d.me;
  const groups = (agencyUser ? agency : owner).filter(
    ([name]) => !(["agent", "staff"].includes(d.role) && name === "Management"),
  );
  if (["agent", "staff"].includes(d.role))
    groups.splice(2, 1, [
      "Intelligence",
      groups[2][1].filter(([name]) => name !== "Automations"),
    ]);
  if (d.role === "agent")
    groups.splice(1, 1, [
      "Growth",
      groups[1][1].filter(([, , v]) => v !== "Agency Acquisition"),
    ]);
  if (["agent", "staff"].includes(d.role))
    groups.splice(groups.length - 1, 0, [
      "Management",
      [
        ["Documents", Folder, "Documents"],
        ...(d.business?.manager ? [settings] : []),
      ],
    ]);
  const links = groups.flatMap(([, items]) => items).filter(([, , key]) => key);
  const name = d.centres.find((c) => c.id === selected)?.name || d.agency;
  const unseen = d.inbox.filter((n) => !n.seen).length;
  const role = (
    {
      admin: "Agency admin",
      agent: "Agency staff",
      owner: "Childcare owner",
      staff: d.business?.manager ? "Childcare manager" : "Childcare staff",
    } as Record<string, string>
  )[d.role];
  function show(p: string) {
    search("");
    filter("");
    set(p);
    dialog.current?.showModal();
  }
  function close() {
    dialog.current?.close();
    set("");
  }
  function jump(v: string, c = selected, t = "") {
    close();
    navigate(v, v === "Centres" ? "" : c, t);
    if (matchMedia("(max-width: 900px)").matches) toggle(false);
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        document.querySelector<HTMLDialogElement>(".v3-side[open]")?.close();
        if (!document.querySelector(".overlay,dialog[open]")) show("Search");
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const matches = (s: string) => s.toLowerCase().includes(query.toLowerCase());
  const notifications = d.inbox.filter(
    (n) =>
      !category ||
      (category === "Unread"
        ? !n.seen
        : category === "Read"
          ? n.seen
          : n.category === category),
  );
  const results = [
    ...links.map(([label, , key]) => ({ label, go: () => jump(key!) })),
    ...d.centres.map((c) => ({
      label: c.name + " · " + c.owner_name,
      go: () => jump("Overview", c.id),
    })),
    ...d.tasks.map((t) => ({
      label: t.title + " · " + d.centres.find((c) => c.id === t.centre)?.name,
      go: () => jump("Action plans", t.centre, t.id),
    })),
  ].filter((r) => matches(r.label));
  return (
    <div
      data-theme={me.appearance}
      data-accent={me.accent}
      className={
        "shell " +
        (collapsed ? "fold" : "") +
        " " +
        (agencyUser ? "agency" : "owner")
      }
    >
      {collapsed && (
        <div
          aria-hidden="true"
          className="cs-shade"
          onClick={() => toggle(false)}
        />
      )}
      <aside ref={drawer} id="cs-drawer">
        <button className="cs-close" onClick={() => toggle(false)}>
          Close menu ×
        </button>
        <strong className="brand">
          {me.logo ? (
            <span
              className="brand-logo"
              style={{
                backgroundImage: "url(data:image/png;base64," + me.logo + ")",
              }}
            />
          ) : (
            <Image src="/icon.svg" width={30} height={30} alt="" />
          )}
          {me.brand_name || "CareScale"}
        </strong>
        <nav aria-label={agencyUser ? "Agency" : "Childcare"}>
          {groups.map(([title, items]) => (
            <div key={title}>
              <h3>{title}</h3>
              {items.map(([label, Icon, key]) => (
                <button
                  key={label}
                  aria-current={key === view ? "page" : undefined}
                  className={key === view ? "active" : ""}
                  disabled={!key}
                  onClick={() => key && jump(key)}
                >
                  <Icon />
                  {label}
                  {!key ? (
                    <em>Unavailable</em>
                  ) : locked(key, me.enabled) ? (
                    <Lock aria-label="Locked" />
                  ) : null}
                </button>
              ))}
            </div>
          ))}
        </nav>
        {admin && (
          <button
            onClick={() => {
              if (window.innerWidth <= 900) toggle(false);
              templates();
            }}
          >
            Manage templates
          </button>
        )}
        <div className="v3-account">
          <i className="v3-avatar">{me.name.slice(0, 1)}</i>
          <div>
            <b>{me.name}</b>
            <br />
            {role}
          </div>
        </div>
      </aside>
      <div className="stage">
        <div className="bar">
          <button
            ref={trigger}
            aria-controls="cs-drawer"
            aria-label="Toggle sidebar"
            onClick={() => toggle(!collapsed)}
          >
            <PanelLeft />
          </button>
          <button
            className="switch"
            onClick={() => show("Switch Workspace")}
            aria-label="Switch Workspace"
          >
            <span>{name}</span>
            <ChevronDown />
          </button>
          <span className="crumb">
            <ChevronRight />
            {links.find(([, , k]) => k === view)?.[0] || view}
          </span>
          <button
            className="finder"
            aria-label="Global search"
            onClick={() => show("Search")}
          >
            <Search />
            <span>
              Search <kbd>⌘ K</kbd>
            </span>
          </button>
          <button
            aria-label="Help and support"
            onClick={() => jump("Help & Support")}
          >
            <LifeBuoy />
          </button>
          <button
            className="bell"
            aria-label={"Notifications, " + unseen + " unread"}
            onClick={() => show("Notifications")}
          >
            <Bell />
            {unseen > 0 && <i>{unseen}</i>}
          </button>
          <button
            aria-label="Profile"
            aria-haspopup="dialog"
            className="avatar"
            onClick={() => show("My Profile")}
          >
            {me.name
              .split(" ")
              .map((s) => s[0])
              .join("")
              .slice(0, 2)
              .toUpperCase()}
          </button>
        </div>
        {children}
      </div>
      <dialog
        className={panel === "Search" ? "palette" : "popover"}
        ref={dialog}
        aria-label={panel}
        onCancel={() => set("")}
        onClick={(e) => {
          if (e.target === dialog.current) close();
        }}
      >
        <div>
          <header>
            <h2>{panel}</h2>
            <button aria-label="Close" className="light" onClick={close}>
              <X />
            </button>
          </header>
          {panel === "My Profile" && (
            <>
              <strong>{me.name}</strong>
              <p>
                {role} · {name}
              </p>
              <hr />
              {[
                "My Profile",
                "Account Settings",
                ...(admin
                  ? ["Agency Settings"]
                  : d.role === "owner"
                    ? ["Business Settings"]
                    : []),
                ...(d.role === "owner" ? ["My Membership"] : []),
                "Notification Preferences",
                "Security",
                "Appearance",
                "Help & Support",
              ].map((label) => (
                <button
                  key={label}
                  onClick={() =>
                    jump(
                      label === "My Membership"
                        ? "Membership"
                        : label.endsWith(" Settings") &&
                            label !== "Account Settings"
                          ? "Settings"
                          : label,
                    )
                  }
                >
                  {label}
                </button>
              ))}
              {admin && (
                <button onClick={() => show("Switch Workspace")}>
                  Switch Workspace
                </button>
              )}
              <hr />
              {exit}
            </>
          )}
          {panel === "Switch Workspace" && (
            <>
              {admin && (
                <button onClick={() => jump("Overview", "")}>{d.agency}</button>
              )}
              {d.representative && (
                <button onClick={() => d.selectLocation("")}>
                  Return to agency
                </button>
              )}
              {d.partner_locations.map((l) => (
                <button
                  key={l.location_id}
                  onClick={() => d.selectLocation(l.location_id)}
                >
                  {l.location_name} · Partner
                </button>
              ))}
              {d.business
                ? d.business.locations.map((l) => (
                    <button
                      key={l.location_id}
                      onClick={() =>
                        l.location_id === d.centres[0].id
                          ? jump("Overview", l.location_id)
                          : d.selectLocation(l.location_id)
                      }
                    >
                      {l.location_name}
                    </button>
                  ))
                : d.centres.map((c) => (
                    <button key={c.id} onClick={() => jump("Overview", c.id)}>
                      {c.name}
                    </button>
                  ))}
            </>
          )}
          {panel === "Search" && (
            <>
              <input
                aria-label="Search workspace"
                placeholder="Search pages, centres and tasks"
                ref={(node) => {
                  if (node && document.activeElement !== node) node.focus();
                }}
                value={query}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    results[0]?.go();
                  }
                }}
              />
              {results.map((r, i) => (
                <button key={i} onClick={r.go}>
                  {r.label}
                </button>
              ))}
              {!results.length && <p>No matches.</p>}
            </>
          )}
          {panel === "Notifications" && (
            <>
              <header>
                <select
                  aria-label="Notification filter"
                  onChange={(e) => filter(e.target.value)}
                >
                  <option value="">All activity</option>
                  {["Unread", "Read", ...categories].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <button disabled={!unseen} onClick={() => read()}>
                  <CheckCheck />
                  Mark all read
                </button>
              </header>
              {!notifications.length && <p>No notifications here yet.</p>}
              {notifications.map((n) => (
                <div className={"notice " + (!n.seen ? "new" : "")} key={n.id}>
                  <button
                    onClick={async () => {
                      if (n.seen || (await read(n.id)))
                        jump(
                          n.task
                            ? "Action plans"
                            : n.category === "Integration failure" && admin
                              ? "Automations"
                              : n.category === "Enrollment target"
                                ? "Analytics"
                                : n.category === "Parent inquiry"
                                  ? "Parent Leads"
                                  : n.category === "Conversation"
                                    ? "Conversations"
                                    : n.category === "Tour"
                                      ? agencyUser
                                        ? "Tours & Appointments"
                                        : "Facility Tours"
                                      : n.category === "Campaign"
                                        ? agencyUser
                                          ? "Campaigns"
                                          : "Marketing"
                                        : n.category === "Enrollment"
                                          ? "Enrollments"
                                          : n.category === "Membership"
                                            ? "Membership"
                                            : "Overview",
                          n.centre,
                          n.task || n.parent_lead || "",
                        );
                    }}
                  >
                    <strong>
                      {n.category} ·{" "}
                      {d.centres.find((c) => c.id === n.centre)?.name}
                    </strong>
                    {n.message}
                    <p>{new Date(n.created).toLocaleString()}</p>
                  </button>
                  {!n.seen && (
                    <button onClick={() => read(n.id)}>Mark read</button>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      </dialog>
    </div>
  );
}
