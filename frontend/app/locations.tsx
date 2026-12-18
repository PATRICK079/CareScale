import { createContext, type FormEvent } from "react";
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
const fields = {
  country: "Country code",
  region: "State / province",
  city: "City",
  street: "Street address",
  postal: "Postal code",
  latitude: "Latitude",
  longitude: "Longitude",
  currency: "Currency code",
  language: "Preferred language",
  phone: "Telephone",
  radius: "Marketing radius",
  zone: "Time zone",
};
const hints: Record<string, string> = {
  country: "US",
  currency: "USD",
  language: "en-US",
  phone: "+12025550123",
  zone: "America/New_York",
};
export function Locations({
  d,
  save,
}: {
  d: Data;
  save: (e: FormEvent<HTMLFormElement>, route: string, extra?: object) => void;
}) {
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
          key={JSON.stringify(values)}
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
            {Object.entries(fields).map(([key, label]) => (
              <label className="flex-col items-start" key={key}>
                {label}
                <input
                  name={key}
                  required={[
                    "city",
                    "zone",
                    "country",
                    "currency",
                    "language",
                  ].includes(key)}
                  placeholder={hints[key]}
                  defaultValue={values[key] ?? ""}
                />
              </label>
            ))}
            {d.role === "owner" && (
              <label>
                Capacity
                <input
                  type="number"
                  name="capacity"
                  min={Math.max(1, c.enrolled)}
                  defaultValue={c.capacity || ""}
                />
              </label>
            )}
            <label>
              Distance
              <select name="units" defaultValue={values.units || "mi"}>
                <option value="mi">Miles</option>
                <option value="km">Kilometres</option>
              </select>
            </label>
          </div>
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
          <button>Save location</button>
        </form>
      </article>
      {d.role === "owner" && (
        <>
          <article>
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
              <label>
                Time zone
                <input required name="zone" defaultValue={c.zone} />
              </label>
              <button>Add location</button>
            </form>
            <p>Use Switch Workspace to open another location.</p>
          </article>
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
                records, including parent information. Verify their identity and
                your authority to share these records. You can delegate services
                separately.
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
        </>
      )}
    </div>
  );
}
