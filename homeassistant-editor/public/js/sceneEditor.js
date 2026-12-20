/**
 * Scene Editor UI component - reuses fieldComponents.createEntityPicker for entity autocomplete
 */

(function () {
    let rowCounter = 0;

    const DOMAIN_STATE_HINTS = {
        light: ['on', 'off'],
        switch: ['on', 'off'],
        fan: ['on', 'off'],
        input_boolean: ['on', 'off'],
        cover: ['open', 'closed'],
        lock: ['locked', 'unlocked'],
        media_player: ['on', 'off', 'idle', 'playing', 'paused'],
        climate: ['heat', 'cool', 'heat_cool', 'auto', 'dry', 'fan_only', 'off'],
        vacuum: ['docked', 'cleaning', 'returning', 'paused']
    };

    function esc(value) {
        if (value === null || value === undefined) return '';
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function splitEntityConfig(config) {
        if (config === null || config === undefined) {
            return { state: '', attrs: {} };
        }
        if (typeof config === 'string' || typeof config === 'number' || typeof config === 'boolean') {
            return { state: String(config), attrs: {} };
        }
        if (typeof config === 'object' && !Array.isArray(config)) {
            const { state, ...attrs } = config;
            return {
                state: state !== undefined && state !== null ? String(state) : '',
                attrs
            };
        }
        return { state: '', attrs: {} };
    }

    function buildStateDatalist(listId, entityId) {
        const domain = entityId && entityId.includes('.') ? entityId.split('.')[0] : '';
        const hints = DOMAIN_STATE_HINTS[domain] || ['on', 'off'];
        return `<datalist id="${listId}">${hints.map(h => `<option value="${esc(h)}"></option>`).join('')}</datalist>`;
    }

    function createEntityRowHtml(entityId, config, onChange) {
        rowCounter += 1;
        const rowId = `scene-row-${rowCounter}`;
        const pickerName = `scene_entity_${rowCounter}`;
        const listId = `scene-states-${rowCounter}`;
        const { state, attrs } = splitEntityConfig(config);
        const hasAttrs = Object.keys(attrs).length > 0;
        const attrsJson = hasAttrs ? JSON.stringify(attrs, null, 2) : '';

        const pickerHtml = window.fieldComponents && typeof window.fieldComponents.createEntityPicker === 'function'
            ? window.fieldComponents.createEntityPicker(pickerName, entityId || '', {
                placeholder: 'Search entity (e.g. light.living_room)...',
                multiple: false,
                onSelect: (selectedId) => {
                    const row = document.getElementById(rowId);
                    if (!row) return;
                    const datalist = row.querySelector(`#${listId}`);
                    if (datalist) {
                        const domain = selectedId && selectedId.includes('.') ? selectedId.split('.')[0] : '';
                        const hints = DOMAIN_STATE_HINTS[domain] || ['on', 'off'];
                        datalist.innerHTML = hints.map(h => `<option value="${esc(h)}"></option>`).join('');
                    }
                    if (typeof onChange === 'function') onChange();
                }
            })
            : `<input type="text" class="scene-entity-fallback-input" value="${esc(entityId)}" placeholder="light.living_room">`;

        return `
            <div class="scene-entity-row" id="${rowId}" data-scene-row="true">
                <div class="scene-entity-row-main">
                    <div class="scene-entity-picker-cell">
                        ${pickerHtml}
                    </div>
                    <div class="scene-entity-state-cell">
                        <input type="text" class="scene-state-input" list="${listId}" value="${esc(state)}" placeholder="state (on/off/...)" autocomplete="off">
                        ${buildStateDatalist(listId, entityId)}
                    </div>
                    <div class="scene-entity-actions">
                        <button type="button" class="btn-icon scene-attrs-toggle ${hasAttrs ? 'has-attrs' : ''}" title="Toggle attributes (JSON)" aria-label="Toggle attributes">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M12 20h9"></path>
                                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                            </svg>
                        </button>
                        <button type="button" class="btn-icon scene-row-remove" title="Remove entity" aria-label="Remove entity">&times;</button>
                    </div>
                </div>
                <div class="scene-entity-attrs-panel" style="display: ${hasAttrs ? 'block' : 'none'};">
                    <label class="scene-attrs-label">Attributes (JSON, optional — e.g. <code>{"brightness": 200}</code>)</label>
                    <textarea class="scene-attrs-input" rows="3" placeholder='{"brightness": 200}' spellcheck="false">${esc(attrsJson)}</textarea>
                    <div class="scene-attrs-error" style="display: none;"></div>
                </div>
            </div>
        `;
    }

    function bindRowEvents(row, onChange) {
        const removeBtn = row.querySelector('.scene-row-remove');
        const attrsToggle = row.querySelector('.scene-attrs-toggle');
        const attrsPanel = row.querySelector('.scene-entity-attrs-panel');
        const attrsInput = row.querySelector('.scene-attrs-input');
        const attrsError = row.querySelector('.scene-attrs-error');
        const stateInput = row.querySelector('.scene-state-input');
        const pickerInput = row.querySelector('.entity-picker-input, .scene-entity-fallback-input');

        if (removeBtn) {
            removeBtn.addEventListener('click', () => {
                row.remove();
                if (typeof onChange === 'function') onChange();
            });
        }
        if (attrsToggle && attrsPanel) {
            attrsToggle.addEventListener('click', () => {
                const isHidden = attrsPanel.style.display === 'none';
                attrsPanel.style.display = isHidden ? 'block' : 'none';
                if (isHidden && attrsInput) attrsInput.focus();
            });
        }
        if (stateInput) {
            stateInput.addEventListener('input', () => {
                if (typeof onChange === 'function') onChange();
            });
        }
        if (pickerInput) {
            pickerInput.addEventListener('input', () => {
                const hidden = row.querySelector('.entity-picker input[type="hidden"]');
                if (hidden) hidden.value = pickerInput.value.trim();
                if (typeof onChange === 'function') onChange();
            });
        }
        if (attrsInput) {
            attrsInput.addEventListener('input', () => {
                const raw = attrsInput.value.trim();
                if (!raw) {
                    attrsError.style.display = 'none';
                    attrsToggle?.classList.remove('has-attrs');
                } else {
                    try {
                        const parsed = JSON.parse(raw);
                        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                            throw new Error('Attributes must be a JSON object');
                        }
                        attrsError.style.display = 'none';
                        attrsToggle?.classList.add('has-attrs');
                    } catch (err) {
                        attrsError.textContent = err.message;
                        attrsError.style.display = 'block';
                    }
                }
                if (typeof onChange === 'function') onChange();
            });
        }
    }

    function renderSceneEditor(container, scene, onChange) {
        if (!container) return;
        const entities = scene && scene.entities && typeof scene.entities === 'object' ? scene.entities : {};
        const entries = Object.entries(entities);

        container.innerHTML = `
            <div class="scene-meta-row">
                <div class="scene-meta-field">
                    <label for="scene-icon-input">Icon (optional)</label>
                    <input type="text" id="scene-icon-input" value="${esc(scene?.icon || '')}" placeholder="mdi:lightbulb-group" autocomplete="off">
                </div>
                <div class="scene-meta-field">
                    <label for="scene-id-display">Scene ID</label>
                    <input type="text" id="scene-id-display" value="${esc(scene?.id || '')}" placeholder="Auto-generated on save" readonly>
                </div>
            </div>
            <div class="scene-entities-header">
                <h3>Entities</h3>
                <button type="button" class="btn-secondary scene-add-entity-btn" id="btn-scene-add-entity">+ Add Entity</button>
            </div>
            <div class="scene-entities-list" id="scene-entities-list">
                ${entries.length
                    ? entries.map(([entityId, cfg]) => createEntityRowHtml(entityId, cfg, onChange)).join('')
                    : '<div class="scene-entities-empty">No entities in this scene yet. Click "+ Add Entity" to add one with autocomplete.</div>'
                }
            </div>
        `;

        const iconInput = container.querySelector('#scene-icon-input');
        if (iconInput) {
            iconInput.addEventListener('input', () => {
                if (typeof onChange === 'function') onChange();
            });
        }

        const listEl = container.querySelector('#scene-entities-list');
        if (listEl) {
            listEl.querySelectorAll('.scene-entity-row').forEach(row => bindRowEvents(row, onChange));
        }

        const addBtn = container.querySelector('#btn-scene-add-entity');
        if (addBtn && listEl) {
            addBtn.addEventListener('click', () => {
                const empty = listEl.querySelector('.scene-entities-empty');
                if (empty) empty.remove();
                const wrapper = document.createElement('div');
                wrapper.innerHTML = createEntityRowHtml('', 'on', onChange);
                const row = wrapper.firstElementChild;
                listEl.appendChild(row);
                bindRowEvents(row, onChange);
                const input = row.querySelector('.entity-picker-input, .scene-entity-fallback-input');
                if (input) input.focus();
                if (typeof onChange === 'function') onChange();
            });
        }
    }

    function collectSceneEditorData(baseScene, nameValue) {
        const container = document.getElementById('scene-editor-section');
        const iconInput = container?.querySelector('#scene-icon-input');
        const entities = {};

        if (container) {
            container.querySelectorAll('.scene-entity-row').forEach(row => {
                const hidden = row.querySelector('.entity-picker input[type="hidden"]');
                const visible = row.querySelector('.entity-picker-input, .scene-entity-fallback-input');
                const entityId = String((hidden && hidden.value) || (visible && visible.value) || '').trim();
                if (!entityId) return;

                const stateInput = row.querySelector('.scene-state-input');
                const stateVal = stateInput ? stateInput.value.trim() : '';
                const attrsInput = row.querySelector('.scene-attrs-input');
                const attrsRaw = attrsInput ? attrsInput.value.trim() : '';

                let attrs = {};
                if (attrsRaw) {
                    try {
                        const parsed = JSON.parse(attrsRaw);
                        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                            attrs = parsed;
                        }
                    } catch (err) {
                        // Keep attrs empty until valid JSON; validateSceneEditor flags invalid rows
                    }
                }

                if (Object.keys(attrs).length > 0) {
                    entities[entityId] = stateVal ? { state: stateVal, ...attrs } : attrs;
                } else {
                    entities[entityId] = stateVal;
                }
            });
        }

        const out = {
            ...(baseScene || {}),
            name: String(nameValue || baseScene?.name || baseScene?.alias || '').trim(),
            alias: String(nameValue || baseScene?.name || baseScene?.alias || '').trim(),
            icon: iconInput ? iconInput.value.trim() : (baseScene?.icon || ''),
            entities,
            _type: 'scene'
        };
        if (!out.icon) delete out.icon;
        return out;
    }

    function validateSceneEditor() {
        const container = document.getElementById('scene-editor-section');
        if (!container) return { valid: true, firstInvalid: null };
        const badInputs = container.querySelectorAll('.scene-attrs-input');
        for (const input of badInputs) {
            const raw = input.value.trim();
            if (!raw) continue;
            try {
                const parsed = JSON.parse(raw);
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                    throw new Error('Attributes must be a JSON object');
                }
            } catch (err) {
                return { valid: false, firstInvalid: input };
            }
        }
        return { valid: true, firstInvalid: null };
    }

    function sceneToYaml(scene) {
        const smartQuote = (val) => {
            if (val === null || val === undefined) return "''";
            if (typeof val === 'number' || typeof val === 'boolean') return String(val);
            const str = String(val);
            if (str === '' || /[\n\t"':#\[\]\{\}\(\)\*&!|,>]/.test(str) || !isNaN(Number(str)) || /^(true|false|on|off|yes|no)$/i.test(str)) {
                return `'${str.replace(/'/g, "''")}'`;
            }
            return str;
        };

        const lines = [
            `id: ${smartQuote(scene?.id || '')}`,
            `name: ${smartQuote(scene?.name || scene?.alias || '')}`
        ];
        if (scene?.icon) lines.push(`icon: ${smartQuote(scene.icon)}`);
        const entities = scene?.entities && typeof scene.entities === 'object' ? scene.entities : {};
        const entries = Object.entries(entities);
        if (entries.length === 0) {
            lines.push('entities: {}');
        } else {
            lines.push('entities:');
            entries.forEach(([entId, cfg]) => {
                if (cfg && typeof cfg === 'object' && !Array.isArray(cfg)) {
                    lines.push(`  ${entId}:`);
                    Object.entries(cfg).forEach(([k, v]) => {
                        lines.push(`    ${k}: ${typeof v === 'object' ? JSON.stringify(v) : smartQuote(v)}`);
                    });
                } else {
                    lines.push(`  ${entId}: ${smartQuote(cfg)}`);
                }
            });
        }
        return lines.join('\n') + '\n';
    }

    window.sceneEditor = {
        renderSceneEditor,
        collectSceneEditorData,
        validateSceneEditor,
        sceneToYaml
    };
})();
