import { people, sample, type Profile } from "./data";
export function extract(text: string) {
  const lines = text
    .split(/\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const fields = Object.fromEntries(
    Object.keys(sample).map((k) => [k, ""]),
  ) as Profile;
  const heading: Record<string, keyof Profile> = {
    name: "Name",
    education: "Education",
    school: "Education",
    companies: "Companies",
    employers: "Companies",
    experience: "Companies",
    "work experience": "Companies",
    skills: "Skills",
    "technical skills": "Skills",
    interests: "Interests",
    project: "Project",
    projects: "Project",
    goal: "Goal",
    objective: "Goal",
  };
  for (let i = 0; i < lines.length; i++) {
    const [key, ...parts] = lines[i].split(":");
    const k = heading[key.trim().toLowerCase()];
    if (typeof k !== "string" || fields[k]) continue;
    const value = parts.join(":").trim() || lines[i + 1] || "";
    if (!heading[value.toLowerCase()]) fields[k] = value.slice(0, 350);
  }
  if (
    !fields.Name &&
    /^[\p{L} .'-]{3,65}$/u.test(lines[0]) &&
    !/resume|curriculum vitae|education/i.test(lines[0])
  )
    fields.Name = lines[0];
  const normalized = " " + text.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
  const find = (terms: string[]) =>
    [...new Set(terms)]
      .filter(
        (t) =>
          t &&
          normalized.includes(
            " " + t.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ",
          ),
      )
      .join(", ")
      .slice(0, 350);
  fields.Education = find(people.map((f) => f.school)) || fields.Education;
  fields.Companies = fields.Companies || find(people.map((f) => f.company));
  fields.Skills =
    fields.Skills ||
    find([
      "React",
      "TypeScript",
      "Node.js",
      "MongoDB",
      "Python",
      "SQL",
      "JavaScript",
      "Express",
      "Java",
      "APIs",
      "Machine learning",
      "Data",
      "DevOps",
      "Design",
      "AI",
    ]);
  return fields;
}
export async function resume(file: File) {
  if (file.size > 5 * 1024 * 1024) throw Error("Choose a PDF under 5 MB.");
  const pdf = await import("pdfjs-dist");
  pdf.GlobalWorkerOptions.workerSrc = (
    await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
  ).default;
  const task = pdf.getDocument({
    data: await file.arrayBuffer(),
    isEvalSupported: false,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > 10) throw Error("Choose a résumé of 10 pages or fewer.");
    let text = "";
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      if (!content.items.some((item) => "str" in item && item.str.trim())) {
        const canvas = document.createElement("canvas"),
          viewport = page.getViewport({
            scale: Math.min(2, 2000 / page.getViewport({ scale: 1 }).height),
          });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext("2d")!, viewport })
          .promise;
        const body = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve),
        );
        const r = await fetch("/api/ocr", { method: "POST", body });
        if (r.ok) text += (await r.json()).text;
      }
      let y = 0;
      for (const item of content.items)
        if ("str" in item) {
          if (Math.abs(item.transform[5] - y) > 3) text += "\n";
          y = item.transform[5];
          text += item.str + (item.hasEOL ? "\n" : " ");
        }
      text += "\n";
    }
    if (text.trim().length < 10)
      throw Error(
        "No selectable text found. Use a text PDF or enter your details manually.",
      );
    return extract(text);
  } finally {
    await task.destroy();
  }
}
