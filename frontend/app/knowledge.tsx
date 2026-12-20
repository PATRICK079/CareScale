import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, FileText } from "lucide-react";

type Entry = {
  id: string;
  title: string;
  answer: string | null;
  source: string | null;
  state: string;
  author: string;
  created: string;
};
type Library = { entries: Entry[]; gaps: { body: string; created: string }[] };
export default function Knowledge({
  cid,
  user,
  api,
  tell,
  refresh,
}: {
  cid: string;
  user: string;
  api: (path: string, body?: object) => Promise<unknown>;
  tell: (s: string) => void;
  refresh: () => void;
}) {
  const path = "copilot/" + cid + "/library";
  const q = useQuery({
    queryKey: ["operations", "library", user, cid],
    queryFn: async () => (await api(path)) as Library,
    refetchInterval: 15000,
    retry: false,
  });
  const [tab, select] = useState("Review"),
    [search, filter] = useState(""),
    [title, ask] = useState(""),
    [answer, edit] = useState(""),
    [source, link] = useState(""),
    [error, warn] = useState(""),
    [busy, lock] = useState(false);
  const entries = q.data?.entries || [],
    gaps = q.data?.gaps || [],
    refs = entries.filter((e) => !e.answer && e.state === "Approved");
  const visible = entries.filter(
    (e) =>
      (tab === "Review"
        ? e.state === "Pending"
        : tab === "FAQs"
          ? e.state === "Approved" && e.answer
          : tab === "Files"
            ? e.state === "Approved" && !e.answer
            : ["Rejected", "Archived"].includes(e.state)) &&
      (e.title + " " + (e.answer || ""))
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  function go(t: string) {
    select(t);
    filter("");
    warn("");
  }
  async function run(work: () => Promise<void>) {
    lock(true);
    warn("");
    try {
      await work();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  async function change(e: Entry, state: string) {
    if (
      state === "Archived" &&
      !confirm(
        "Archive this item and any answers linked to it? Pending automatic replies will be cancelled.",
      )
    )
      return;
    if (
      state === "Approved" &&
      e.answer &&
      !confirm(
        "Publish this answer for parent replies? It replaces any approved answer to the same question and cancels pending automatic replies.",
      )
    )
      return;
    await run(async () => {
      await api(path + "/" + e.id, { state });
      tell("Item " + state.toLowerCase());
      await q.refetch();
      refresh();
    });
  }
  return (
    <section className="library">
      <h2>
        <BookOpen size={17} /> Knowledge library
      </h2>
      <p>
        Submit parent-facing information for another owner or authorized agency
        administrator to review. Approved FAQs match the full question, ignoring
        case, spacing and trailing punctuation.
      </p>
      <div className="msgbar">
        {["Review", "FAQs", "Files", "Gaps", "History"].map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            className={tab === t ? "" : "light"}
            onClick={() => go(t)}
          >
            {t} ·{" "}
            {t === "Gaps"
              ? gaps.length
              : entries.filter((e) =>
                  t === "Review"
                    ? e.state === "Pending"
                    : t === "History"
                      ? ["Rejected", "Archived"].includes(e.state)
                      : e.state === "Approved" &&
                        Boolean(e.answer) === (t === "FAQs"),
                ).length}
          </button>
        ))}
      </div>
      {tab === "Files" && (
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            const form = ev.currentTarget;
            const file = new FormData(form).get("file") as File;
            void run(async () => {
              if (!file.size || file.size > 2097152)
                throw Error("Choose a nonempty file up to 2 MB.");
              const attachment = await new Promise<string>(
                (resolve, reject) => {
                  const reader = new FileReader();
                  reader.onload = () =>
                    resolve(String(reader.result).split(",")[1]);
                  reader.onerror = () => reject(Error("Cannot read file"));
                  reader.readAsDataURL(file);
                },
              );
              await api(path, { title: file.name, attachment });
              form.reset();
              go("Review");
              tell("File submitted");
              await q.refetch();
            });
          }}
        >
          <label>
            Private reference · PDF or TXT up to 2 MB
            <input required type="file" name="file" accept=".pdf,.txt" />
          </label>
          <button disabled={busy}>Submit file</button>
          <p>
            Use approved references to write FAQs manually. Files stay private
            and are never sent to the model. Exclude family records.
          </p>
        </form>
      )}
      {tab === "FAQs" && (
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            void run(async () => {
              await api(path, { title, answer, source: source || null });
              ask("");
              edit("");
              link("");
              go("Review");
              tell("FAQ submitted");
              await q.refetch();
            });
          }}
        >
          <fieldset disabled={busy}>
            <label>
              Parent question
              <input
                required
                maxLength={240}
                value={title}
                onChange={(e) => ask(e.target.value)}
              />
            </label>
            <label>
              Approved reference
              <select value={source} onChange={(e) => link(e.target.value)}>
                <option value="">No file</option>
                {refs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Parent-facing answer
              <textarea
                required
                maxLength={650}
                value={answer}
                onChange={(e) => edit(e.target.value)}
              />
            </label>
          </fieldset>
          <button disabled={busy}>Submit FAQ</button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {q.isError ? (
        <button onClick={() => q.refetch()}>
          Unable to load library · Retry
        </button>
      ) : !q.data ? (
        <p className="skeleton">Loading library…</p>
      ) : tab === "Gaps" ? (
        <>
          <p>
            Recent unanswered questions from Copilot and Autopilot. Remove
            personal details before submitting a reusable FAQ.
          </p>
          {!gaps.length && <p>No open questions recorded.</p>}
          {gaps.map((g) => (
            <article key={g.body}>
              <p>{g.body}</p>
              <button
                className="light"
                onClick={() => {
                  ask(g.body.slice(0, 240));
                  edit("");
                  link("");
                  go("FAQs");
                }}
              >
                Draft FAQ
              </button>
            </article>
          ))}
        </>
      ) : (
        <>
          <input
            type="search"
            placeholder="Search library"
            aria-label="Search library"
            value={search}
            onChange={(e) => filter(e.target.value)}
          />
          {!visible.length && (
            <p>{search ? "No matching records." : "No items in this view."}</p>
          )}
          {visible.map((e) => (
            <article key={e.id}>
              <small>
                <span className="v3-pill">{e.answer ? "FAQ" : "File"}</span>{" "}
                {e.state} ·{" "}
                {e.author === user ? "Your submission" : "Another manager"} ·{" "}
                {new Date(e.created).toLocaleDateString()}
              </small>
              <h3>{e.title}</h3>
              {e.answer ? (
                <p>{e.answer}</p>
              ) : (
                <button
                  className="light"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const { file } = (await api(path + "/" + e.id)) as {
                        file: string;
                      };
                      const a = document.createElement("a");
                      a.download = e.title;
                      a.href = URL.createObjectURL(
                        new Blob(
                          [Uint8Array.from(atob(file), (c) => c.charCodeAt(0))],
                          { type: "application/octet-stream" },
                        ),
                      );
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
                    })
                  }
                >
                  <FileText size={15} /> Download
                </button>
              )}
              {e.source && (
                <p>Source · {entries.find((r) => r.id === e.source)?.title}</p>
              )}
              <div className="msgbar">
                {e.state === "Pending" && (
                  <>
                    {e.author === user ? (
                      <small>Awaiting another manager</small>
                    ) : (
                      <button
                        disabled={busy}
                        onClick={() => change(e, "Approved")}
                      >
                        Approve
                      </button>
                    )}
                    <button
                      className="light"
                      disabled={busy}
                      onClick={() => {
                        if (confirm("Reject this submission?"))
                          void change(e, "Rejected");
                      }}
                    >
                      Reject
                    </button>
                  </>
                )}
                {e.state === "Approved" && (
                  <button
                    disabled={busy}
                    className="light"
                    onClick={() => change(e, "Archived")}
                  >
                    Archive
                  </button>
                )}
                {e.state !== "Pending" &&
                  (e.answer || e.state === "Approved") && (
                    <button
                      className="light"
                      onClick={() => {
                        ask(e.answer ? e.title : "");
                        edit(e.answer || "");
                        link(
                          e.answer
                            ? refs.find((r) => r.id === e.source)?.id || ""
                            : e.id,
                        );
                        go("FAQs");
                      }}
                    >
                      {e.answer ? "Revise FAQ" : "Write FAQ"}
                    </button>
                  )}
              </div>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
