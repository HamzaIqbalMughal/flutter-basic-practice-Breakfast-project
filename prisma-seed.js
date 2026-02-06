const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

const roles = [
  "Super Admin",
  "Secretary",
  "District Food Controller",
  "MukhtiarKar",
  "Center Incharge",
];

function normalizeName(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const cleaned = String(value).trim().replace(/\s+/g, " ");
  return cleaned.length ? cleaned : null;
}

function loadRows(dataPath) {
  const rawText = fs.readFileSync(dataPath, "utf8");
  const parsed = JSON.parse(rawText);

  if (Array.isArray(parsed)) {
    return parsed;
  }
  if (parsed && Array.isArray(parsed.sindh_profile)) {
    return parsed.sindh_profile;
  }
  throw new Error(
    "Unexpected JSON shape. Expected array or { sindh_profile: [] }."
  );
}

function toMapKey(parts) {
  return parts.join("||");
}

async function main() {
  for (const name of roles) {
    await prisma.role.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }
  console.log("Roles seeded successfully");

  const defaultPath = path.resolve(
    __dirname,
    "sindh_profile_202602041319.json"
  );
  const dataPath = process.env.SEED_DATA_PATH || defaultPath;

  if (!fs.existsSync(dataPath)) {
    throw new Error(
      `Seed data not found at ${dataPath}. Set SEED_DATA_PATH to override.`
    );
  }

  const rows = loadRows(dataPath);
  const normalized = rows.map((row) => ({
    division: normalizeName(row.division)?.toUpperCase(),
    district: normalizeName(row.district)?.toUpperCase(),
    taluka: normalizeName(row.taluka)?.toUpperCase(),
    deh: normalizeName(row.deh)?.toUpperCase(),
  }));

  const valid = normalized.filter(
    (row) => row.division && row.district && row.taluka && row.deh
  );
  const skipped = normalized.length - valid.length;
  if (skipped > 0) {
    console.warn(`Skipping ${skipped} rows with missing names.`);
  }

  const divisionMap = new Map();
  for (const row of valid) {
    if (!divisionMap.has(row.division)) {
      divisionMap.set(row.division, { name: row.division });
    }
  }

  await prisma.division.createMany({
    data: Array.from(divisionMap.values()),
    skipDuplicates: true,
  });
  const divisions = await prisma.division.findMany({
    select: { id: true, name: true },
  });
  const divisionIdByName = new Map(
    divisions.map((division) => [division.name, division.id])
  );

  const districtMap = new Map();
  for (const row of valid) {
    const divisionId = divisionIdByName.get(row.division);
    if (!divisionId) {
      continue;
    }
    const key = toMapKey([divisionId, row.district]);
    if (!districtMap.has(key)) {
      districtMap.set(key, { name: row.district, division_id: divisionId });
    }
  }

  await prisma.district.createMany({
    data: Array.from(districtMap.values()),
    skipDuplicates: true,
  });
  const districts = await prisma.district.findMany({
    select: { id: true, name: true, division_id: true },
  });
  const districtIdByKey = new Map(
    districts.map((district) => [
      toMapKey([district.division_id, district.name]),
      district.id,
    ])
  );

  const talukaMap = new Map();
  for (const row of valid) {
    const divisionId = divisionIdByName.get(row.division);
    const districtId = districtIdByKey.get(
      toMapKey([divisionId, row.district])
    );
    if (!districtId) {
      continue;
    }
    const key = toMapKey([districtId, row.taluka]);
    if (!talukaMap.has(key)) {
      talukaMap.set(key, { name: row.taluka, district_id: districtId });
    }
  }

  await prisma.taluka.createMany({
    data: Array.from(talukaMap.values()),
    skipDuplicates: true,
  });
  const talukas = await prisma.taluka.findMany({
    select: { id: true, name: true, district_id: true },
  });
  const talukaIdByKey = new Map(
    talukas.map((taluka) => [
      toMapKey([taluka.district_id, taluka.name]),
      taluka.id,
    ])
  );

  const dehMap = new Map();
  for (const row of valid) {
    const divisionId = divisionIdByName.get(row.division);
    const districtId = districtIdByKey.get(
      toMapKey([divisionId, row.district])
    );
    const talukaId = talukaIdByKey.get(toMapKey([districtId, row.taluka]));
    if (!talukaId) {
      continue;
    }
    const key = toMapKey([talukaId, row.deh]);
    if (!dehMap.has(key)) {
      dehMap.set(key, { name: row.deh, taluka_id: talukaId });
    }
  }

  await prisma.deh.createMany({
    data: Array.from(dehMap.values()),
    skipDuplicates: true,
  });

  console.log("Divisions, Districts, Talukas, and Dehs seeded successfully");
  console.log("Seed complete:");
  console.log(`  Divisions: ${divisionMap.size}`);
  console.log(`  Districts: ${districtMap.size}`);
  console.log(`  Talukas: ${talukaMap.size}`);
  console.log(`  Dehs: ${dehMap.size}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
