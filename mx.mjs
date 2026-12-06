import { tsImport } from "tsx/esm/api";
const { checkDomains } = await tsImport("./intelligence.ts", import.meta.url);
const results = await checkDomains();
console.table(results);
console.log(
  Object.values(results).filter((x) => x.result === "MX found").length,
  "of",
  Object.keys(results).length,
  "domains returned MX records. No mailbox verified.",
);
