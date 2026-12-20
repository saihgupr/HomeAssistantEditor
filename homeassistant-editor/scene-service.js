/**
 * Scene Service - CRUD operations for Home Assistant scenes
 */

import fs from 'fs';
import yaml from 'js-yaml';
import path from 'path';
import { HA_SCHEMA } from './automation-service.js';

const fileCache = new Map();

async function getCachedFileEntry(filePath) {
  try {
    const stats = await fs.promises.stat(filePath);
    const cached = fileCache.get(filePath);
    if (cached && cached.mtimeMs === stats.mtimeMs) {
      return cached;
    }
    const content = await fs.promises.readFile(filePath, 'utf-8');
    const entry = { mtimeMs: stats.mtimeMs, content, data: undefined };
    fileCache.set(filePath, entry);
    return entry;
  } catch (error) {
    fileCache.delete(filePath);
    throw error;
  }
}

async function getCachedContent(filePath) {
  return (await getCachedFileEntry(filePath)).content;
}

async function getCachedYaml(filePath) {
  const entry = await getCachedFileEntry(filePath);
  if (entry.data === undefined) {
    entry.data = yaml.load(entry.content, { schema: HA_SCHEMA });
  }
  return entry.data;
}

async function addYamlFilesFromDir(dirPath, targetArray) {
  try {
    const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        await addYamlFilesFromDir(full, targetArray);
      } else if (entry.isFile() && (entry.name.endsWith('.yaml') || entry.name.endsWith('.yml'))) {
        if (!targetArray.includes(full)) {
          targetArray.push(full);
        }
      }
    }
  } catch (err) {
    // Ignore missing directories
  }
}

export async function getSceneFilePaths(configPath) {
  const configFile = path.join(configPath, 'configuration.yaml');
  const scenePaths = [];
  const addPathIfUnique = (p) => {
    if (p && !scenePaths.includes(p)) scenePaths.push(p);
  };

  try {
    const configContent = await getCachedContent(configFile);
    const lines = configContent.split('\n');

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      const match = trimmed.match(/^([\w\-]+(?:\s+[\w\-]+)?):\s*!(include|include_dir_list|include_dir_named|include_dir_merge_list|include_dir_merge_named)\s+(.+)$/);
      if (!match) continue;

      const key = match[1].toLowerCase();
      const tag = match[2];
      const rawTarget = match[3].trim().replace(/^['"]|['"]$/g, '');
      const targetPath = path.isAbsolute(rawTarget) ? rawTarget : path.resolve(configPath, rawTarget);
      const isDir = tag.startsWith('include_dir');

      const isScene = key === 'scene' || key.startsWith('scene ') || key.includes('scenes');
      const isPackage = key.includes('package');

      if (!isScene && !isPackage) continue;

      if (isDir) {
        await addYamlFilesFromDir(targetPath, scenePaths);
      } else {
        addPathIfUnique(targetPath);
        try {
          const subContent = await getCachedContent(targetPath);
          const subDir = path.dirname(targetPath);
          for (const subLine of subContent.split('\n')) {
            const subTrim = subLine.trim();
            if (!subTrim || subTrim.startsWith('#')) continue;
            const subMatch = subTrim.match(/^([\w\-]+(?:\s+[\w\-]+)?):\s*!(include|include_dir_list|include_dir_named|include_dir_merge_list|include_dir_merge_named)\s+(.+)$/);
            if (!subMatch) continue;
            const subKey = subMatch[1].toLowerCase();
            const subTag = subMatch[2];
            const subRawTarget = subMatch[3].trim().replace(/^['"]|['"]$/g, '');
            const subTargetPath = path.isAbsolute(subRawTarget) ? subRawTarget : path.resolve(subDir, subRawTarget);
            if (isScene || subKey === 'scene' || subKey.startsWith('scene ') || subKey.includes('scenes') || isPackage) {
              if (subTag.startsWith('include_dir')) {
                await addYamlFilesFromDir(subTargetPath, scenePaths);
              } else {
                addPathIfUnique(subTargetPath);
              }
            }
          }
        } catch (err) {
          // Ignore unreadable nested include
        }
      }
    }
  } catch (err) {
    // Missing configuration.yaml; fall through to default scenes.yaml
  }

  const defaultScenes = path.join(configPath, 'scenes.yaml');
  if (fs.existsSync(defaultScenes)) {
    addPathIfUnique(defaultScenes);
  }
  if (scenePaths.length === 0) {
    scenePaths.push(defaultScenes);
  }

  return scenePaths;
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function findSceneLineNumber(lines, id, name) {
  const escapeRegExp = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (id) {
    const rx = new RegExp(`^\\s*-\\s+id:\\s*['"]?${escapeRegExp(id)}['"]?`);
    for (let i = 0; i < lines.length; i++) {
      if (rx.test(lines[i])) return i + 1;
    }
  }
  if (name) {
    const rx = new RegExp(`^\\s*-?\\s*name:\\s*['"]?${escapeRegExp(name)}['"]?`);
    for (let i = 0; i < lines.length; i++) {
      if (rx.test(lines[i])) return i + 1;
    }
  }
  return 1;
}

function normalizeSceneRecord(raw, { configPath, filePath, index, lines }) {
  if (!raw || typeof raw !== 'object') return null;
  const hasSceneFields = raw.name || raw.entities || raw.metadata || raw.icon || raw.id;
  if (!hasSceneFields) return null;

  const sceneName = raw.name || (raw.id ? String(raw.id) : `Scene ${index + 1}`);
  const sceneId = raw.id !== undefined && raw.id !== null && String(raw.id).trim() !== ''
    ? String(raw.id).trim()
    : slugify(sceneName) || `scene_${index}`;

  const entities = raw.entities && typeof raw.entities === 'object' && !Array.isArray(raw.entities)
    ? raw.entities
    : {};

  return {
    ...raw,
    id: sceneId,
    name: sceneName,
    alias: sceneName, // Used by shared editor header/search/list
    icon: raw.icon || '',
    entities,
    metadata: raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : undefined,
    file: path.relative(configPath, filePath),
    fullPath: filePath,
    index,
    enabled: true,
    _type: 'scene',
    lineNumber: findSceneLineNumber(lines, sceneId, sceneName)
  };
}

function stripInternalSceneFields(scene) {
  const {
    alias,
    file,
    fullPath,
    index,
    enabled,
    _type,
    lineNumber,
    last_triggered,
    entity_id,
    description,
    mode,
    category,
    variables,
    ...rest
  } = scene || {};

  const out = {};
  const idStr = rest.id !== undefined && rest.id !== null ? String(rest.id).trim() : '';
  if (idStr) out.id = idStr;
  out.name = String(rest.name || alias || idStr || 'New Scene').trim();
  if (rest.icon && String(rest.icon).trim()) out.icon = String(rest.icon).trim();

  // Preserve extra scene fields (metadata, snapshot_entities, etc.)
  Object.keys(rest).forEach((key) => {
    if (key === 'id' || key === 'name' || key === 'icon' || key === 'entities') return;
    if (rest[key] !== undefined && rest[key] !== null) {
      out[key] = rest[key];
    }
  });

  const cleanEntities = {};
  if (rest.entities && typeof rest.entities === 'object' && !Array.isArray(rest.entities)) {
    Object.entries(rest.entities).forEach(([entId, cfg]) => {
      const cleanId = String(entId || '').trim();
      if (!cleanId) return;
      cleanEntities[cleanId] = cfg;
    });
  }
  out.entities = cleanEntities;
  return out;
}

export function sceneToYaml(scene) {
  return yaml.dump(stripInternalSceneFields(scene), {
    indent: 2,
    lineWidth: -1,
    noRefs: true,
    quotingType: "'"
  });
}

export async function extractScenes(configPath) {
  const scenePaths = await getSceneFilePaths(configPath);
  const results = await Promise.all(scenePaths.map(async (filePath) => {
    try {
      const content = await getCachedContent(filePath);
      const data = await getCachedYaml(filePath);
      const lines = content.split('\n');
      const items = [];

      if (Array.isArray(data)) {
        data.forEach((entry, index) => {
          const normalized = normalizeSceneRecord(entry, { configPath, filePath, index, lines });
          if (normalized) items.push(normalized);
        });
      } else if (data && typeof data === 'object') {
        // Package files embed scenes under `scene:` key
        if (Array.isArray(data.scene)) {
          data.scene.forEach((entry, index) => {
            const normalized = normalizeSceneRecord(entry, { configPath, filePath, index, lines });
            if (normalized) items.push(normalized);
          });
        } else if (data.entities || (data.name && !data.automation && !data.script)) {
          const normalized = normalizeSceneRecord(data, { configPath, filePath, index: 0, lines });
          if (normalized) items.push(normalized);
        }
      }
      return items;
    } catch (err) {
      return [];
    }
  }));

  return results.flat();
}

export async function getScene(id, configPath) {
  const scenes = await extractScenes(configPath);
  const targetId = String(id);
  return scenes.find((s) => String(s.id) === targetId) || null;
}

export async function getRawSceneYaml(id, configPath) {
  const scene = await getScene(id, configPath);
  if (!scene) return null;
  return sceneToYaml(scene);
}

async function writeYamlList(filePath, list) {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  const dumped = yaml.dump(list, {
    indent: 2,
    lineWidth: -1,
    noRefs: true,
    quotingType: "'"
  });
  await fs.promises.writeFile(filePath, dumped, 'utf-8');
  fileCache.delete(filePath);
}

export async function createScene(sceneData, configPath) {
  const defaultFile = path.join(configPath, 'scenes.yaml');
  let existing = [];
  if (fs.existsSync(defaultFile)) {
    const loaded = await getCachedYaml(defaultFile);
    if (Array.isArray(loaded)) existing = loaded;
  }

  const clean = stripInternalSceneFields(sceneData);
  if (!clean.id || clean.id.startsWith('new_')) {
    clean.id = String(Date.now());
  }

  existing.push(clean);
  await writeYamlList(defaultFile, existing);

  return {
    ...clean,
    alias: clean.name,
    file: path.relative(configPath, defaultFile),
    fullPath: defaultFile,
    index: existing.length - 1,
    enabled: true,
    _type: 'scene'
  };
}

export async function updateScene(id, sceneData, configPath) {
  const existingScene = await getScene(id, configPath);
  if (!existingScene) {
    throw new Error(`Scene "${id}" not found`);
  }

  const targetFile = existingScene.fullPath;
  const loaded = await getCachedYaml(targetFile);
  const clean = stripInternalSceneFields({ ...sceneData, id: sceneData?.id || existingScene.id });

  if (Array.isArray(loaded)) {
    const idx = loaded.findIndex((entry) => entry && String(entry.id) === String(id));
    const replaceIdx = idx !== -1 ? idx : existingScene.index;
    loaded[replaceIdx] = clean;
    await writeYamlList(targetFile, loaded);
  } else if (loaded && typeof loaded === 'object' && Array.isArray(loaded.scene)) {
    const idx = loaded.scene.findIndex((entry) => entry && String(entry.id) === String(id));
    const replaceIdx = idx !== -1 ? idx : existingScene.index;
    loaded.scene[replaceIdx] = clean;
    const dumped = yaml.dump(loaded, { indent: 2, lineWidth: -1, noRefs: true, quotingType: "'" });
    await fs.promises.writeFile(targetFile, dumped, 'utf-8');
    fileCache.delete(targetFile);
  } else {
    const dumped = yaml.dump(clean, { indent: 2, lineWidth: -1, noRefs: true, quotingType: "'" });
    await fs.promises.writeFile(targetFile, dumped, 'utf-8');
    fileCache.delete(targetFile);
  }

  return clean;
}

export async function deleteScene(id, configPath) {
  const existingScene = await getScene(id, configPath);
  if (!existingScene) {
    throw new Error(`Scene "${id}" not found`);
  }

  const targetFile = existingScene.fullPath;
  const loaded = await getCachedYaml(targetFile);

  if (Array.isArray(loaded)) {
    const next = loaded.filter((entry, idx) => {
      if (!entry) return false;
      if (entry.id !== undefined && entry.id !== null) {
        return String(entry.id) !== String(id);
      }
      return idx !== existingScene.index;
    });
    await writeYamlList(targetFile, next);
  } else if (loaded && typeof loaded === 'object' && Array.isArray(loaded.scene)) {
    loaded.scene = loaded.scene.filter((entry, idx) => {
      if (!entry) return false;
      if (entry.id !== undefined && entry.id !== null) {
        return String(entry.id) !== String(id);
      }
      return idx !== existingScene.index;
    });
    const dumped = yaml.dump(loaded, { indent: 2, lineWidth: -1, noRefs: true, quotingType: "'" });
    await fs.promises.writeFile(targetFile, dumped, 'utf-8');
    fileCache.delete(targetFile);
  } else {
    await fs.promises.unlink(targetFile);
    fileCache.delete(targetFile);
  }

  return true;
}
