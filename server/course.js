// Workspace names are display labels. Keep generated files portable to Windows and macOS.
export function mediaName(name) {
  return (
    name
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .replace(/^\.+/, "_")
      .replace(/[. ]+$/g, "") || "course"
  );
}
const normalize = (name) => name.normalize("NFC").replace(/\s/g, "");
export function courseSpace(spaces, course, workspace = "", create) {
  if (
    typeof course !== "string" ||
    !normalize(course) ||
    course.length > 300 ||
    typeof workspace !== "string"
  )
    throw Error("课程名无效");
  const pool = spaces.filter((s) => s.id !== "demo");
  const target = workspace.trim() || course;
  const id = workspace && pool.find((s) => s.id === workspace);
  if (id) return id;
  let matches = pool.filter((s) => s.name === target);
  if (!matches.length)
    matches = pool.filter((s) => normalize(s.name) === normalize(target));
  if (!workspace && !matches.length) {
    const alias = /^计算机数学基础[IⅠ1]?$/.test(normalize(course))
      ? "数学分析"
      : normalize(course) === "操作系统"
        ? "OS"
        : "";
    matches = pool.filter((s) => s.name === alias);
  }
  if (!matches.length && !workspace && create) {
    const name = course.trim();
    if (name.length > 60 || /[\x00-\x1f]/.test(name))
      throw Error("请先创建简短的工作区名称，再指定该工作区");
    return create(name);
  }
  if (!matches.length) throw Error("请先创建同名工作区，或填写已有工作区名称");
  if (matches.length > 1) throw Error("有多个同名工作区，请填写工作区 ID");
  return matches[0];
}
