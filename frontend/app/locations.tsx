import {
  ProfileFields,
  Programmes,
  zoneOptions,
  suggested,
} from "./onboarding/controls";
import { Switcher } from "./surfaces";
import { SearchSelect, countries } from "./onboarding/options";
import { useState, createContext, type FormEvent } from "react";
import type { Data } from "./workspace";
export const LocationContext = createContext("");
export type Business = {
  name: string;
  independent: boolean;
  partner_available: boolean;
  manager: boolean;
  managers: string[];
  locations: { location_id: string; location_name: string }[];
  counts: {
    enquiries: number;
    tours: number;
    followups: number;
    enrolled: number;
    total: number;
  };
};
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function BusinessFields({
  initial,
  tab,
}: {
  initial: Record<string, string>;
  tab: string;
}) {
  const [v, set] = useState(initial);
  return (
    <>
      <ProfileFields v={v} set={set} mode="settings" tab={tab} />
      <div hidden={tab !== "Profile"}>
        <Programmes
          value={v.program || ""}
          change={(program) => set({ ...v, program })}
        />
      </div>
      {Object.entries({
        language: "Preferred language",
        latitude: "Latitude",
        longitude: "Longitude",
        radius: "Marketing radius",
      }).map(([k, label]) => (
        <label
          key={k}
          hidden={tab !== (k === "language" ? "Profile" : "Marketing radius")}
        >
          {label}
          <input
            name={k}
            required={k === "language"}
            value={v[k] ?? ""}
            onChange={(e) => set({ ...v, [k]: e.target.value })}
          />
        </label>
      ))}
    </>
  );
}
export function NewCentreProfile() {
  const [enabled, toggle] = useState(false),
    [v, set] = useState<Record<string, string>>({});
  return (
    <>
      <label>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => toggle(e.target.checked)}
        />
        Include a business profile
      </label>
      {enabled && (
        <div className="new-profile">
          <ProfileFields v={v} set={set} mode="client" />
          <Programmes
            value={v.program || ""}
            change={(program) => set({ ...v, program })}
          />
        </div>
      )}
    </>
  );
}
function NewLocationFields({ zone }: { zone: string }) {
  const [country, select] = useState(""),
    [value, change] = useState(zone);
  return (
    <>
      <SearchSelect
        label="Country for time zone"
        optional
        options={countries}
        value={country}
        select={(c) => {
          select(c);
          change(c ? suggested(c).zone : zone);
        }}
      />
      <SearchSelect
        name="zone"
        label="Time zone"
        value={value}
        options={zoneOptions(country)}
        select={change}
      />
    </>
  );
}
export function Locations({
  d,
  save,
}: {
  d: Data;
  save: (e: FormEvent<HTMLFormElement>, route: string, extra?: object) => void;
}) {
  const [tab, change] = useState("Profile");
  const b = d.business,
    c = d.centres[0];
  if (!b || !c || !(d.role === "owner" || b.manager)) return null;
  const values: Record<string, string> = Object.fromEntries(
    Object.entries({ ...c.location, zone: c.zone })
      .filter(([k]) => k !== "hours")
      .map(([k, v]) => [k, String(v ?? "")]),
  );
  return (
    <div className="space-y-4 mb-5">
      <Switcher
        label="Business settings"
        value={tab}
        change={change}
        options={[
          "Profile",
          "Business address",
          "Operating hours",
          "Marketing radius",
          ...(d.role === "owner" ? ["Permissions"] : []),
        ]}
      />
      <article>
        <h2>Business profile · {c.name}</h2>
        <p>
          {b.independent ? "Independent location" : "Connected to " + d.agency}
        </p>
        <p>
          Local advertising uses this centre’s physical address. Save your
          street, city and country for campaign planning.
        </p>
        <form
          hidden={tab === "Permissions"}
          key={JSON.stringify(values)}
          onInvalidCapture={(e) => {
            const target = e.target as HTMLInputElement;
            const field =
              target.name ||
              target.closest<HTMLElement>("[data-field]")?.dataset.field ||
              "";
            change(
              ["city", "country", "street", "postal", "region"].includes(field)
                ? "Business address"
                : ["units", "radius", "latitude", "longitude"].includes(field)
                  ? "Marketing radius"
                  : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].includes(
                        field,
                      )
                    ? "Operating hours"
                    : "Profile",
            );
            requestAnimationFrame(() => target.focus());
          }}
          onSubmit={(e) => {
            const data = new FormData(e.currentTarget);
            save(e, "business/location", {
              hours: Object.fromEntries(
                days.flatMap((day) =>
                  data.get(day) ? [[day, data.get(day)]] : [],
                ),
              ),
            });
          }}
        >
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 my-4">
            <BusinessFields initial={values} tab={tab} />
            {d.role === "owner" && (
              <label hidden={tab !== "Profile"}>
                Capacity
                <input
                  type="number"
                  name="capacity"
                  min={Math.max(1, c.enrolled)}
                  defaultValue={c.capacity || ""}
                />
              </label>
            )}
          </div>
          <div hidden={tab !== "Operating hours"}>
            <p>Local operating hours · Leave closed days blank</p>
            <div className="grid sm:grid-cols-3 gap-3 my-3">
              {days.map((day) => (
                <label key={day}>
                  {day}
                  <input
                    name={day}
                    placeholder="08:00-17:00"
                    defaultValue={c.location.hours?.[day]}
                  />
                </label>
              ))}
            </div>
          </div>
          <button>Save location</button>
        </form>
      </article>
      {d.role === "owner" && (
        <>
          <article hidden={tab !== "Profile"}>
            <h2>Add an independent location</h2>
            <form
              className="flex flex-wrap gap-3"
              onSubmit={(e) => save(e, "business/locations")}
            >
              <label>
                Name
                <input required name="name" />
              </label>
              <label>
                Capacity
                <input required type="number" name="capacity" min="1" />
              </label>
              <NewLocationFields key={c.id} zone={c.zone} />
              <button>Add location</button>
            </form>
            <p>Use Switch Workspace to open another location.</p>
          </article>
          <div hidden={tab !== "Permissions"}>
            {d.team.members
              .filter((m) => m.role === "staff" && !m.disabled)
              .map((m) => (
                <form
                  key={m.id}
                  onSubmit={(e) =>
                    save(e, "business/manager/" + m.id, {
                      enabled: !b.managers.includes(m.id),
                    })
                  }
                >
                  <button>
                    {b.managers.includes(m.id)
                      ? "Remove manager access for"
                      : "Make manager ·"}{" "}
                    {m.name}
                  </button>
                </form>
              ))}
            {b.independent && !b.partner_available && (
              <article>
                <h2>Connect a marketing agency</h2>
                <p>
                  The named representative will be able to see this location’s
                  records, including parent information. Verify their identity
                  and your authority to share these records. You can delegate
                  services separately.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (
                      confirm(
                        "Give this representative access to this location’s records?",
                      )
                    )
                      save(e, "business/connect", { confirm: true });
                  }}
                >
                  <label>
                    Agency name
                    <input required name="agency" />
                  </label>
                  <label>
                    Agency representative ID
                    <input required name="representative" />
                  </label>
                  <button>Connect agency</button>
                </form>
              </article>
            )}
            {(b.partner_available || !b.independent) && (
              <article>
                <h2>Agency access</h2>
                <p>
                  Disconnecting removes agency access, disables integrations and
                  revokes outstanding invitations and portal links. Reconnecting
                  restores agency visibility. Review delegated services
                  separately.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (
                      confirm(
                        b.independent
                          ? "Restore agency visibility for this location?"
                          : "Disconnect this agency and revoke links?",
                      )
                    )
                      save(e, "business/partner", {
                        linked: b.independent,
                        confirm: true,
                      });
                  }}
                >
                  <button>
                    {b.independent
                      ? "Reconnect original agency"
                      : "Disconnect agency"}
                  </button>
                </form>
              </article>
            )}
          </div>
        </>
      )}
    </div>
  );
}
