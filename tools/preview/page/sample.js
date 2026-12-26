(() => {
  const DAY = 86400000;
  const THUMBS = "/preview/thumbs/";
  const quixel = "Quixel Megascans";
  const pictures = [
    "forest_floor", "dirty_metal", "rippled_sand", "forest_cluster", "granite_rock", "grassy_soil", "striped_asphalt",
    "brick_wall", "white_marble", "desert_ledge", "coastal_cliff", "beach_pebbles", "axe", "forest_path", "lichen_rock",
  ];
  const categories = {
    "3d-model": ["Rocks", "3D/Nature/Rocks"],
    material: ["Surfaces", "Materials/Surfaces"],
    hdri: ["Skies", "HDRI/Skies"],
    decal: ["Ground", "Decals/Ground"],
    brush: ["Sculpting", "Brushes/Sculpting"],
    animation: ["Locomotion", "Animation/Locomotion"],
    vfx: ["Weather", "VFX/Weather"],
    audio: ["Ambience", "Audio/Ambience"],
    ui: ["Icons", "UI/Icons"],
    "game-template": ["Adventure", "Game templates/Adventure"],
    "game-system": ["Gameplay", "Game systems/Gameplay"],
    "tool-and-plugin": ["Editor", "Tools and plugins/Editor"],
    "tutorials-examples": ["Lighting", "Tutorials/Lighting"],
  };
  const scan = ["unreal-engine", "uefn", "fbx", "gltf", "z-brush", "additional-files"];
  const surface = ["texture-set", "gltf", "converted-files", "additional-files"];
  const exchange = ["fbx", "obj", "glb", "blender"];
  const engine = ["unreal-engine"];
  const both = ["unreal-engine", "unity"];

  const rows = [
    ["Forest Floor", "material", quixel, "forest_floor", surface, "Professional", 4.2, 128, "ground forest moss leaves", 0],
    ["Dirty Metal", "material", quixel, "dirty_metal", surface, "Professional", 4.6, 87, "metal scratched industrial", 1],
    ["Nordic Forest Cluster Medium", "3d-model", quixel, "forest_cluster", scan, "Professional", 4.8, 342, "rock moss nordic forest", 2],
    ["Rippled Sand", "material", quixel, "rippled_sand", surface, "Personal", 4, 41, "sand desert beach ground", 2],
    ["Granite Rock", "3d-model", quixel, "granite_rock", scan, "Professional", 5, 19, "rock granite lichen", 3],
    ["Old Woodcutter Axe", "3d-model", "Northfield Props", "axe", exchange, "Personal", 4.7, 1204, "axe tool medieval wood", 4],
    ["Modular Medieval Harbour Village With Interiors, Boats, Market Stalls and Weather Variants for Large Open Worlds", "3d-model", "Saltwind Interactive Environment Studio", "coastal_cliff", both, "Professional", 4.4, 2310, "medieval harbour modular village environment", 5],
    ["Grassy Soil", "material", quixel, "grassy_soil", surface, "Personal", 4.1, 22, "ground grass soil", 6],
    ["Overcast Quarry", "hdri", "Skyroom", "desert_ledge", ["image", "additional-files"], "Professional", 4.9, 76, "sky overcast outdoor", 6],
    ["Third Person Traversal", "game-system", "Pathmaker Systems", "forest_path", engine, "Personal", 4.5, 512, "movement climbing traversal", 8],
    ["Striped Asphalt", "material", quixel, "striped_asphalt", surface, "Professional", 3.9, 33, "road asphalt street", 9],
    ["Rain and Fog", "vfx", "Driftworks", null, engine, "Personal", 4.3, 198, "weather rain fog niagara", 10],
    ["Brick Wall Worn", "material", quixel, "brick_wall", surface, "Professional", 4.8, 64, "brick wall building", 11],
    ["Woodland Ambience", "audio", "Hollow Oak Sound", "missing", ["additional-files"], "Personal", 4.6, 58, "forest birds wind ambience", 12],
    ["Ziarat White Marble", "material", quixel, "white_marble", surface, "Professional", 4.2, 90, "marble stone interior", 13],
    ["Field Notes Interface", "ui", "Papercut Interfaces", "beach_pebbles", both, "Personal", 3.6, 14, "interface menu icons", 14],
    ["Desert Western Ledge Rock Small 07", "3d-model", quixel, "desert_ledge", scan, "Professional", 4.1, 27, "rock desert ledge", 16],
    ["Survival Game Kit", "game-template", "Pathmaker Systems", "coastal_cliff", engine, "Professional", 4, 871, "survival crafting inventory", 18],
    ["Nordic Coastal Cliff", "3d-model", quixel, "coastal_cliff", scan, "Professional", 4.7, 455, "cliff nordic coast rock", 20],
    ["Muddy Tyre Tracks", "decal", quixel, "beach_pebbles", ["image", "unreal-engine"], "Personal", 4.4, 36, "mud ground tracks", 21],
    ["Sword and Shield Combat Set", "animation", "Motion Yard", "axe", both, "Personal", 4.5, 640, "combat sword melee", 23],
    ["Rock Sculpting Brushes", "brush", "Clayroom", "granite_rock", ["z-brush"], "Personal", 4.9, 211, "sculpting rock brushes", 25],
    ["Spline Fence Tool", "tool-and-plugin", "Bench Tools", null, engine, "Professional", 4.2, 95, "spline editor level", 27],
    ["Lighting a Small Interior", "tutorials-examples", "Lamp Lessons", "white_marble", engine, "Personal", 0, 0, "lighting interior lumen", 28],
    ["Beach Sand With Pebbles", "3d-model", quixel, "beach_pebbles", scan, "Professional", 4, 12, "beach sand pebbles", 31],
    ["Forest Path", "material", quixel, "forest_path", surface, "Personal", 5, 48, "ground forest path", 34],
    ["Lichen Rock", "3d-model", quixel, "lichen_rock", scan, "Professional", 5, 73, "rock lichen moss", 38],
    ["Butcher Room Props", "3d-model", "Red Cellar", "axe", exchange, "Personal", 4.1, 187, "horror props blood", 40, "mature"],
    ["Torn Bandage Decals", "decal", "Red Cellar", null, ["image"], "Personal", 3.4, 9, "horror decal blood", 41, "mature"],
    ["Old Harbour Crane", null, null, null, [], "Professional", 0, 0, "", 44, "gone"],
    ["Stylized Grass Pack", null, null, null, [], "Personal", 0, 0, "", 47, "gone"],
    ["Dialogue Graph", null, null, null, [], "Personal", 0, 0, "", 52, "gone"],
    ["Winter Pine Trees", "3d-model", "Saltwind Interactive Environment Studio", "forest_cluster", both, "Personal", 4.6, 402, "tree pine snow forest", 55, "not owned"],
    ["Cobblestone Street", "material", "Studio Kiln", "striped_asphalt", surface, "Personal", 4.3, 66, "street stone medieval", 58],
    ["Clear Morning Lake", "hdri", "Skyroom", "white_marble", ["image"], "Professional", 4.7, 31, "sky morning lake", 60],
    ["Inventory and Crafting", "game-system", "Bench Tools", "brick_wall", engine, "Professional", 4.4, 720, "inventory crafting items", 64],
    ["Sandstone Arch", "3d-model", quixel, "desert_ledge", scan, "Professional", 4.8, 140, "rock arch desert", 70],
    ["Footsteps on Twelve Surfaces", "audio", "Hollow Oak Sound", null, ["additional-files"], "Professional", 4.8, 263, "footsteps gravel wood snow", 76],
    ["Campfire and Torches", "vfx", "Driftworks", "forest_path", engine, "Personal", 4.6, 389, "fire torch smoke niagara", 82],
    ["Plain Locomotion", "animation", "Motion Yard", null, both, "Personal", 4.1, 930, "walk run idle", 88],
    ["Mossy Stone Wall", "3d-model", "Northfield Props", "lichen_rock", exchange, "Personal", 4.2, 54, "wall stone moss", 95],
    ["Clay Roof Tiles", "material", "Studio Kiln", "brick_wall", surface, "Personal", 3.8, 17, "roof tiles building", 104],
    ["Quick Material Switcher", "tool-and-plugin", "Bench Tools", "dirty_metal", engine, "Professional", 4.5, 44, "editor materials workflow", 118],
    ["Pixel Icons, 400 Pieces", "ui", "Papercut Interfaces", null, ["image", "unity"], "Personal", 4.7, 156, "icons pixel interface", 130],
    ["Top Down Tactics Starter", "game-template", "Pathmaker Systems", "grassy_soil", ["unity"], "Personal", 3.7, 88, "tactics grid turns", 145],
    ["Dry Riverbed", "material", quixel, "beach_pebbles", surface, "Professional", 4.4, 29, "ground river dry stones", 160],
    ["Fabric Fold Brushes", "brush", "Clayroom", "rippled_sand", ["z-brush", "blender"], "Personal", 4.3, 72, "sculpting cloth folds", 180],
    ["Landscape Basics", "tutorials-examples", "Lamp Lessons", "forest_floor", engine, "Personal", 4, 5, "landscape terrain", 200],
    ["Rusted Shipping Container", "3d-model", "Northfield Props", "dirty_metal", ["fbx", "maya", "3ds-max"], "Personal", 4.5, 318, "container industrial metal", 230],
    ["Volcanic Rock Set", "3d-model", quixel, "granite_rock", scan, "Professional", 4.9, 205, "rock volcanic lava", 260],
    ["Studio Softbox", "hdri", "Skyroom", "dirty_metal", ["image"], "Personal", 4.6, 83, "studio light softbox", 300],
    ["Leaf Litter", "decal", quixel, "forest_floor", ["image", "unreal-engine"], "Professional", 4.2, 25, "leaves forest ground", 340],
    ["Alpine Boulder", "3d-model", quixel, "lichen_rock", scan, "Professional", 4.7, 61, "rock boulder alpine", 400],
    ["Snow Packed", "material", quixel, "white_marble", surface, "Professional", 4.1, 38, "snow ground winter", 460],
    ["Cave Entrance", "3d-model", quixel, "coastal_cliff", scan, "Personal", 4.3, 47, "cave rock entrance", 520],
    ["Ünter den Linden Façade", "3d-model", "Atelier Größe", "brick_wall", ["cinema-4d", "usd", "usdz"], "Personal", 4, 8, "building facade berlin", 600],
    ["12 Gravel Variations", "material", "Studio Kiln", "forest_path", surface, "Personal", 4.5, 102, "gravel ground road", 700],
    ["Undated Import", "3d-model", "Northfield Props", "axe", ["obj"], null, null, null, "", null],
    ["Shared Mannequin", "animation", "Motion Yard", "granite_rock", ["metahuman", "unreal-engine"], "Personal", 4.8, 57, "character mannequin", null],
    ["Handheld Lantern", "3d-model", "Northfield Props", "rippled_sand", exchange, "Professional", 4.9, 1530, "lantern lamp medieval", 820],
  ];

  const uid = (index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
  const picture = (name) => (name ? `${THUMBS}${name}.jpg` : null);

  function build(row, index, now) {
    const [title, type, seller, thumb, formats, license, average, ratings, tags, daysAgo, flag] = row;
    const gone = flag === "gone";
    const start = Math.max(0, pictures.indexOf(thumb));
    const gallery = thumb ? [thumb, ...[4, 7, 11].map((step) => pictures[(start + step) % pictures.length])] : [];
    const acquiredAt = daysAgo === null ? null : new Date(now - daysAgo * DAY - (index % 20) * 60000).toISOString();
    const [category, path] = categories[type] || [];
    return {
      uid: uid(index),
      title,
      url: `https://www.fab.com/listings/${uid(index)}`,
      listingType: type,
      category: type ? { name: category, path } : null,
      tags: tags ? tags.split(" ") : [],
      seller,
      sellerUrl: seller ? `https://www.fab.com/sellers/${encodeURIComponent(seller)}` : null,
      thumbnail: picture(thumb),
      images: gallery.map(picture),
      formats,
      rating: average === null ? undefined : { average, count: ratings },
      isFree: true,
      isMature: flag === "mature",
      publishedAt: gone ? null : new Date(now - ((daysAgo ?? 0) + 200) * DAY).toISOString(),
      description: gone ? "" : `${title} is a ready to use asset with clean naming and sensible scale. It includes source files, sample setups and notes on performance. Textures are 4K, tested in bright and dark scenes, and every part can be used on its own.`,
      library: { assetUid: uid(index + 500000), acquiredAt, license },
      status: gone || flag === "not owned" ? flag : "ok",
      syncedAt: new Date(now - DAY).toISOString(),
      raw: { uid: uid(index + 500000), createdAt: acquiredAt, listing: { uid: uid(index), title } },
    };
  }

  const first = ["Alpine", "Coastal", "Weathered", "Quiet", "Broken", "Northern", "Painted", "Ancient", "Dry", "Heavy", "Folded", "Hidden"];
  const second = ["Boulder", "Timber", "Plaster", "Path", "Gate", "Canyon", "Cloth", "Engine", "Lantern", "Bridge", "Stone", "Field"];

  function generate(now, count, offset) {
    return Array.from({ length: count }, (_, position) => {
      const index = offset + position;
      const row = [...rows[(index * 7) % rows.length]];
      row[0] = `${first[index % first.length]} ${second[Math.floor(index / first.length) % second.length]} ${index}`;
      if (row[2]) row[2] = index % 3 ? row[2] : `Studio ${1 + (index % 90)}`;
      row[7] = row[7] === null ? null : (index * 37) % 900;
      row[9] = (index * 13) % 1400;
      if (row[10] === "gone" && index % 4) row.splice(1, 10, "material", quixel, pictures[index % pictures.length], surface, "Personal", 4.2, index % 300, "ground stone", row[9]);
      return build(row, index, now);
    });
  }

  globalThis.sampleUid = uid;
  globalThis.sampleNames = rows.filter((row) => row[1]).map((row) => row[0]);
  globalThis.sampleLibrary = (now) => rows.map((row, index) => build(row, index, now));
  globalThis.sampleLarge = (now, count) => generate(now, count, 1000);
  globalThis.sampleArrivals = (now, count) => generate(now, count, 900000).map((item, index) => ({
    ...item,
    library: { ...item.library, acquiredAt: new Date(now - index * 60000).toISOString() },
  }));
})();
