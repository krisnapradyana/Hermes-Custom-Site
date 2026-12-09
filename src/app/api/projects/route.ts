import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { auth } from "@/auth";
import { requireUser } from "@/lib/user-key";
import { readProjects, updateProjects } from "@/lib/projects-store";
import { isUnderMount } from "@/lib/fs-access";
import { scheduleTrackerUpdate } from "@/lib/tracker";
import { uid } from "@/lib/uid";
import { Project } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COLORS = ["#2a73e1", "#6a9b7e", "#7d8bc4", "#c4a35a", "#a3719b"];

/**
 * Standard folder template for a BRAND NEW project — the studio's canonical
 * structure, created inside the chosen location. Matches the layout used on
 * every past project.
 */
const TEMPLATE_FOLDERS = [
  "Assets",
  "Audio",
  "Comments",
  "FINAL OUTPUT",
  "From Client",
  "INPUT",
  "Preview",
  "Project Brief",
  "REF",
  "Timeline",
  "Working file",
];

/** Filesystem-safe folder name; empty string = nothing valid left. */
const cleanFolderName = (raw: string) =>
  raw
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/^[. ]+|[. ]+$/g, "")
    .slice(0, 120);

const errText = (err: unknown) => (err instanceof Error ? err.message : "unknown error");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function isDir(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

/** How long to wait for Drive to confirm a folder after a failed mkdir.
 *  rclone learns about remote changes through its poll interval (15 s on
 *  the server), so this must comfortably exceed that. */
const CONFIRM_MS = 30_000;
const CONFIRM_STEP_MS = 3_000;

/**
 * mkdir on the rclone Drive mount, tolerant of its false failures.
 *
 * rclone can answer EIO when the Drive API call is slow or retried — even
 * though Google DID create the folder. mkdir is never retried blindly: Drive
 * allows two folders with the same name, so a second attempt could make a
 * duplicate. Instead, wait for the folder to show up; only if it never does
 * is the original error real.
 */
async function ensureDir(dir: string, confirmUntil = Date.now() + CONFIRM_MS): Promise<void> {
  try {
    await fs.mkdir(dir);
    return;
  } catch (err) {
    if (await isDir(dir)) return; // EEXIST, or the "failed" mkdir did land
    if ((err as NodeJS.ErrnoException).code === "EEXIST") throw err; // exists, but not a folder
    while (Date.now() < confirmUntil) {
      await sleep(CONFIRM_STEP_MS);
      if (await isDir(dir)) return;
    }
    throw err;
  }
}

/** A folder left behind by a create that reported failure: it holds only
 *  template folders (or nothing) and no project uses it yet. */
async function isLeftoverFromFailedCreate(dir: string): Promise<boolean> {
  const projects = await readProjects();
  const norm = (p?: string) => (p ?? "").replace(/\/+$/, "");
  if (projects.some((p) => norm(p.workingFolder) === norm(dir))) return false;
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return false;
  }
  return names.every((n) => n.startsWith(".") || TEMPLATE_FOLDERS.includes(n));
}

async function creator(): Promise<{ name: string; slackId?: string }> {
  try {
    const s = await auth();
    if (s?.user) return { name: s.user.name ?? "Someone", slackId: s.user.slackId };
  } catch {}
  return { name: "You" };
}

export async function GET() {
  const gate = await requireUser();
  if (gate.denied) return gate.denied;
  return NextResponse.json({ projects: await readProjects() });
}

export async function POST(req: NextRequest) {
  const gate = await requireUser();
  if (gate.denied) return gate.denied;
  let body: Partial<Project> & { newFolder?: { parent?: string; name?: string } };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  if (!body.name?.trim()) return NextResponse.json({ error: "Name required" }, { status: 400 });

  // ── Brand-new project: create the folder + the standard template inside
  // the chosen location, and make it the working folder. No project is
  // created unless the project folder itself exists on the Drive.
  if (body.newFolder) {
    const parent = (body.newFolder.parent ?? "").trim();
    const folderName = cleanFolderName(body.newFolder.name ?? "");
    if (!folderName) {
      return NextResponse.json({ error: "Folder name is required" }, { status: 400 });
    }
    if (!parent || !isUnderMount(parent)) {
      return NextResponse.json(
        { error: "Location must be a folder inside the shared Drive" },
        { status: 400 }
      );
    }
    try {
      const st = await fs.stat(parent);
      if (!st.isDirectory()) throw new Error("not a directory");
    } catch {
      return NextResponse.json({ error: "That location does not exist on the Drive" }, { status: 400 });
    }
    const target = path.join(parent, folderName);
    if (await isDir(target)) {
      // An earlier attempt may have created the folder on Drive and still
      // reported an error (see ensureDir). Re-use it only when it is clearly
      // that leftover: nothing but template folders inside, and no project
      // already pointing at it. Anything else is someone's real folder.
      if (!(await isLeftoverFromFailedCreate(target))) {
        return NextResponse.json(
          { error: `"${folderName}" already exists in that location — pick another name or use Existing project mode` },
          { status: 409 }
        );
      }
    } else {
      try {
        await ensureDir(target);
      } catch (err) {
        return NextResponse.json(
          {
            error:
              `Could not create the project folder on the Drive (${errText(err)}). ` +
              `Check whether "${folderName}" appeared in Drive before trying again — if it did, ` +
              `creating the project again with the same name will pick it up.`,
          },
          { status: 502 }
        );
      }
    }
    // The project folder exists from here on. A template sub-folder that
    // won't create is not worth losing the project over: create the rest and
    // log what is missing (it can be added by hand in Drive).
    // One shared confirmation budget, so a dying mount can't hold the request
    // for 30 s per folder.
    const templateDeadline = Date.now() + CONFIRM_MS;
    const missing: string[] = [];
    for (const f of TEMPLATE_FOLDERS) {
      try {
        await ensureDir(path.join(target, f), templateDeadline);
      } catch (err) {
        missing.push(f);
        console.warn(`[projects] template folder "${f}" not created in ${target}: ${errText(err)}`);
      }
    }
    if (missing.length > 0) {
      console.warn(`[projects] ${target}: ${missing.length} template folder(s) missing: ${missing.join(", ")}`);
    }
    body.workingFolder = target;
  }

  // Schedule fields: plain ISO dates or nothing.
  const isoDate = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

  const by = await creator();
  let project: Project | null = null;
  await updateProjects((list) => {
    project = {
      id: uid("proj"),
      name: body.name!.trim(),
      description: body.description?.trim() ?? "",
      color: COLORS[list.length % COLORS.length],
      createdAt: new Date().toISOString(),
      workingFolder: body.workingFolder?.trim() || undefined,
      driveFolder: body.driveFolder?.trim() || undefined,
      startDate: isoDate(body.startDate),
      deadline: isoDate(body.deadline),
      createdBy: by,
      tags: Array.isArray(body.tags)
        ? body.tags.filter((t) => ["flagship", "high-budget", "retainer", "first-client"].includes(t))
        : undefined,
    };
    return [...list, project];
  });
  scheduleTrackerUpdate();
  return NextResponse.json({ project });
}
