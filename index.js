/**
 * Based on Character Music Player
github.com/dayeom295-eng/character-music-player
 */

(async function () {
    const {
        eventSource,
        event_types,
        extensionSettings: extension_settings,
        saveSettingsDebounced,
        ConnectionManagerRequestService,
    } = SillyTavern.getContext();

    const EXTENSION_NAME = 'ytmusic';

    const DEFAULT_SETTINGS = Object.freeze({
        enabled: true,
        playbackTarget: 'ytmusic', // 'ytmusic' (no API) | 'youtube' (uses API + thumbnail)
        youtubeApiKey: '',
        youtubeQuotaState: { date: '', exhausted: [] },
        cooldownMinutes: 3,
        recentMessageCount: 6,
        triggerSensitivity: 'high',
        triggerSensitivityVersion: 2,
        cardStyle: 'chip',
        connectionProfileId: 'current',
        avoidMusic: '',
        preferredMusic: '',
        customApiProvider: 'main',
        customApiKey: '',
        customApiModel: '',
        customApiEndpoint: '',
        songHistory: [],
        widgetPosition: null,
        widgetScale: 1,
    });

    const TRIGGER_PATTERNS = [
        'anger', 'angry', 'furious', 'annoyed', 'sad', 'tears', 'cry', 'crying', 'butterflies', 'excited', 'ecstatic',
        'despair', 'longing', 'lonely', 'lonesome', 'tense', 'afraid', 'fear',
        'music', 'song', 'track', 'melody', 'rhythm', 'hum', 'humming', 'playlist', 'earphones', 'headphones', 'bgm',
        'piano', 'guitar', 'instrumental', 'acoustic',
        'dawn', 'late night', 'sunset', 'dusk', 'twilight', 'moonlight', 'rain', 'raining', 'snow', 'snowing',
        'drive', 'driving', 'walk', 'walking', 'cafe', 'bed', 'sleep', 'commute',
        'comfort', 'healing', 'memories', 'airpods', 'speaker', 'audio', 'play', 'radio',
        'happy', 'smile', 'laugh', 'warm', 'cozy', 'peaceful', 'moved', 'romantic', 'love', 'confession', 'kiss', 'date',
        'depressed', 'empty', 'exhausted', 'tired', 'hurt', 'anxious', 'worried', 'sorry', 'regret', 'breakup',
        'wind', 'sky', 'stars', 'night sky', 'morning', 'sunlight', 'clouds', 'waves', 'ocean', 'forest', 'flowers',
        'scent', 'spring', 'summer', 'autumn', 'winter',
        'quiet', 'silence', 'atmosphere', 'mood', 'moment', 'scene', 'heart', 'feeling', 'thoughts', 'dream', 'rest',
        'travel', 'window',
        '분노', '화가', '격분', '열받', '짜증', '슬픔', '눈물', '울음', '설렘', '두근', '흥분', '황홀', '절망', '그리움', '외로움', '쓸쓸', '긴장', '두려움',
        '음악', '노래', '곡', '멜로디', '리듬', '흥얼', '콧노래', '듣고 있', '틀어', '플레이리스트', '이어폰', '헤드폰', '피아노', '기타', '연주',
        '새벽', '늦은 밤', '저녁 노을', '황혼', '달빛', '빗소리', '비가 내리', '눈이 내리', '드라이브', '산책', '카페', '침대', '잠들기 전', '귀갓길',
        '위로', '힐링', '추억', '에어팟', '스피커', '오디오', '재생', '뮤직',
        '좋아', '행복', '웃음', '미소', '포근', '따뜻', '편안', '평화', '감동', '감성', '낭만', '로맨틱', '사랑', '고백', '키스', '데이트',
        '우울', '허무', '공허', '지쳤', '피곤', '힘들', '아프', '괴로', '답답', '불안', '초조', '걱정', '미안', '후회', '이별',
        '바람', '하늘', '별', '밤하늘', '아침', '햇살', '구름', '파도', '바다', '숲', '꽃', '향기', '계절', '봄', '여름', '가을', '겨울',
        '조용', '고요', '분위기', '순간', '장면', '마음', '기분', '생각', '꿈', '잠', '휴식', '쉼', '여행', '창밖'
    ];

    let lastCardTime = 0;
    let isProcessing = false;
    let lastProcessedMsgKey = null;

    function getSettings() {
        if (!extension_settings[EXTENSION_NAME]) {
            extension_settings[EXTENSION_NAME] = structuredClone(DEFAULT_SETTINGS);
        }
        const s = extension_settings[EXTENSION_NAME];
        if (!Object.hasOwn(s, 'triggerSensitivityVersion')) {
            if (s.triggerSensitivity === 'medium') s.triggerSensitivity = 'high';
            s.triggerSensitivityVersion = 2;
            saveSettingsDebounced();
        }
        for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
            if (!Object.hasOwn(s, k)) s[k] = structuredClone(v);
        }
        return s;
    }

    function clampRecentMessageCount(value) {
        const parsed = parseInt(value, 10);
        if (Number.isNaN(parsed)) return 6;
        return Math.max(1, Math.min(50, parsed));
    }

    function clampScale(value) {
        const num = Number(value);
        if (!Number.isFinite(num)) return 1;
        return Math.max(0.7, Math.min(1.4, num));
    }

    function injectFloatingWidgetStyles() {
        if ($('#cmp-v4-runtime-style').length) return;
        const css = `
            #cmp-floating-container {
                position: fixed !important;
                z-index: 9999 !important;
                flex-direction: column;
                align-items: stretch;
                transform-origin: top left;
                touch-action: manipulation;
            }
            .cmp-widget-shell {
                position: relative;
                display: flex;
                flex-direction: column;
                align-items: stretch;
            }
            .music-card-drag {
                display: flex;
                align-items: center;
                justify-content: center;
                height: 16px;
                margin-bottom: 2px;
                border-radius: 10px 10px 4px 4px;
                background: rgba(20, 20, 26, 0.72);
                backdrop-filter: blur(8px);
                cursor: grab;
                touch-action: none;
                user-select: none;
                -webkit-user-select: none;
            }
            .music-card-drag::before {
                content: '';
                width: 34px;
                height: 4px;
                border-radius: 999px;
                background: rgba(255, 255, 255, 0.45);
            }
            .music-card-drag.is-dragging {
                cursor: grabbing;
                background: rgba(45, 45, 60, 0.9);
            }
            .cmp-resize-handle {
                position: absolute;
                right: -4px;
                bottom: -4px;
                width: 22px;
                height: 22px;
                border-radius: 50%;
                background: rgba(30, 30, 40, 0.85);
                border: 1px solid rgba(255, 255, 255, 0.28);
                color: rgba(255, 255, 255, 0.85);
                font-size: 11px;
                display: flex;
                align-items: center;
                justify-content: center;
                cursor: nwse-resize;
                touch-action: none;
                user-select: none;
                -webkit-user-select: none;
                z-index: 5;
            }
        `;
        $('head').append(`<style id="cmp-v4-runtime-style">${css}</style>`);
    }

    function stripBrokenLinkDebris(text) {
        let s = String(text || '');
        s = s.replace(/\]\s*\(\s*https?:\/\/[^)\s]*\)/gi, ' ');
        s = s.replace(/\[[^\]]*\]\s*\(\s*https?:\/\/[^)\s]*\)/gi, ' ');
        s = s.replace(/https?:\/\/music\.youtube\.com\/search\?[^\s)"\]]*/gi, ' ');
        s = s.replace(/https?:\/\/(?:www\.)?youtube\.com\/results\?[^\s)"\]]*/gi, ' ');
        s = s.replace(/\[+|\]+/g, ' ');
        return s.replace(/\s+/g, ' ').trim();
    }

    function buildSearchUrl(queryText, target = null) {
        const mode = target || getSettings().playbackTarget || 'ytmusic';
        const cleaned = stripBrokenLinkDebris(queryText) || 'music';
        if (mode === 'youtube') {
            return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(cleaned);
        }
        return 'https://music.youtube.com/search?q=' + encodeURIComponent(cleaned);
    }

    async function initExtension() {
        const s = getSettings();
        injectFloatingWidgetStyles();

        const htmlText = await $.get('scripts/extensions/third-party/' + EXTENSION_NAME + '/settings.html');
        const $html = $(htmlText);

        $('body').append($html.filter('#cmp-panel'));

        const menuBtnHtml = $html.filter('#cmp-open-btn-wrapper').html();

        const attachWandButton = () => {
            const $menu = $('#extensionsMenu');
            if (!$menu.length) return false;
            if ($menu.find('#cmp-open-btn').length > 0) return true;

            $menu.append(menuBtnHtml);
            $menu.find('#cmp-open-btn').off('click.cmpWand keydown.cmpWand')
                .on('click.cmpWand', function (e) {
                    e.stopPropagation();
                    const panel = $('#cmp-panel');
                    if (panel.hasClass('cmp-panel-open')) {
                        panel.removeClass('cmp-panel-open');
                    } else {
                        panel.addClass('cmp-panel-open');
                        $menu.hide();
                        $('#extensionsMenuButton').removeClass('active');
                    }
                })
                .on('keydown.cmpWand', function (e) {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        $(this).trigger('click.cmpWand');
                    }
                });
            return true;
        };

        attachWandButton();
        setTimeout(attachWandButton, 500);
        setTimeout(attachWandButton, 1500);

        const wandObserver = new MutationObserver(() => {
            attachWandButton();
        });
        wandObserver.observe(document.body, { childList: true, subtree: true });

        $('#cmp-panel-close').on('click', () => $('#cmp-panel').removeClass('cmp-panel-open'));

        $(document).on('click', function (e) {
            if ($('#cmp-panel').hasClass('cmp-panel-open')) {
                if (!$(e.target).closest('#cmp-panel').length && !$(e.target).closest('#cmp-open-btn, #extensionsMenuButton').length) {
                    $('#cmp-panel').removeClass('cmp-panel-open');
                }
            }
            if ($('.cmp-history-popover').length) {
                if (!$(e.target).closest('.cmp-history-popover').length && !$(e.target).closest('.music-card-history').length) {
                    $('.cmp-history-popover').remove();
                }
            }
        });

        function updateApiSectionVisibility(target) {
            if (target === 'youtube') {
                $('#cmp-yt-api-section').show();
            } else {
                $('#cmp-yt-api-section').hide();
            }
        }

        $('#cmp-enabled').prop('checked', s.enabled).on('change', function () {
            getSettings().enabled = this.checked;
            saveSettingsDebounced();
        });
        $('#cmp-playback-target').val(s.playbackTarget || 'ytmusic').on('change', function () {
            const val = this.value === 'youtube' ? 'youtube' : 'ytmusic';
            getSettings().playbackTarget = val;
            updateApiSectionVisibility(val);
            saveSettingsDebounced();
        });
        updateApiSectionVisibility(s.playbackTarget || 'ytmusic');

        $('#cmp-apikey').val(s.youtubeApiKey || '').on('input', function () {
            getSettings().youtubeApiKey = this.value.trim();
            saveSettingsDebounced();
        });
        $('#cmp-cooldown').val(s.cooldownMinutes).on('input', function () {
            getSettings().cooldownMinutes = Math.max(1, parseInt(this.value, 10) || 3);
            saveSettingsDebounced();
        });
        const initialRecentCount = clampRecentMessageCount(s.recentMessageCount);
        s.recentMessageCount = initialRecentCount;
        $('#cmp-recent-count').val(initialRecentCount).on('input change', function () {
            const clamped = clampRecentMessageCount(this.value);
            getSettings().recentMessageCount = clamped;
            if (document.activeElement !== this) this.value = clamped;
            saveSettingsDebounced();
        });
        $('#cmp-sensitivity').val(s.triggerSensitivity).on('change', function () {
            getSettings().triggerSensitivity = this.value;
            saveSettingsDebounced();
        });
        $('#cmp-cardstyle').val(s.cardStyle || 'chip').on('change', function () {
            getSettings().cardStyle = this.value;
            saveSettingsDebounced();
        });

        populateConnectionProfileOptions();
        $('#cmp-connection-profile').on('change', function () {
            getSettings().connectionProfileId = this.value;
            saveSettingsDebounced();
            updateConnectionProfileHint();
        });
        $('#cmp-refresh-profiles').on('click', () => {
            populateConnectionProfileOptions();
            toastr.info('Connection profiles refreshed.', 'Music Player');
        });
        $('#cmp-avoid-music').val(s.avoidMusic || '').on('input', function () {
            getSettings().avoidMusic = this.value.trim();
            saveSettingsDebounced();
        });
        $('#cmp-preferred-music').val(s.preferredMusic || '').on('input', function () {
            getSettings().preferredMusic = this.value.trim();
            saveSettingsDebounced();
        });

        $('#cmp-help-toggle').on('click', () => $('#cmp-help-box').slideToggle(200));
        $('#cmp-ai-help-toggle').on('click', () => $('#cmp-ai-box').slideToggle(200));

        function toggleCustomFields(val) {
            if (val === 'main') {
                $('#cmp-custom-fields').hide();
            } else {
                $('#cmp-custom-fields').css('display', 'flex');
                if (val === 'custom') $('#cmp-api-endpoint').show();
                else $('#cmp-api-endpoint').hide();
            }
        }

        $('#cmp-api-provider').val(s.customApiProvider || 'main').on('change', function () {
            getSettings().customApiProvider = this.value;
            saveSettingsDebounced();
            toggleCustomFields(this.value);
        });
        $('#cmp-api-key').val(s.customApiKey).on('input', function () {
            getSettings().customApiKey = this.value.trim();
            saveSettingsDebounced();
        });
        $('#cmp-api-model').val(s.customApiModel).on('input', function () {
            getSettings().customApiModel = this.value.trim();
            saveSettingsDebounced();
        });
        $('#cmp-api-endpoint').val(s.customApiEndpoint).on('input', function () {
            getSettings().customApiEndpoint = this.value.trim();
            saveSettingsDebounced();
        });

        toggleCustomFields(s.customApiProvider || 'main');

        $('#cmp-test-btn').on('click', async function () {
            const btn = $(this);
            const prevHtml = btn.html();
            btn.html('<i class="fa-solid fa-spinner fa-spin"></i> Testing...');
            btn.prop('disabled', true);

            const dummyPrompt = 'System test. Reply strictly with this JSON object only:\n{"title":"Blinding Lights","artist":"The Weeknd","reason":"Connection OK"}';
            try {
                const resText = await getAiResponse(dummyPrompt);
                if (!resText) {
                    toastr.error('Empty API response. Check your API key, model name, or profile.', 'Music Player Error');
                    return;
                }
                const parsed = parseJsonSafely(resText);
                if (!parsed) {
                    toastr.warning('Model did not return valid JSON.', 'Music Player Warning');
                    return;
                }
                const currentSettings = getSettings();
                const target = currentSettings.playbackTarget || 'ytmusic';
                const videoInfo = await searchYouTube(parsed, currentSettings.youtubeApiKey);
                toastr.info(
                    target === 'youtube'
                        ? (videoInfo?.videoId ? 'YouTube 직접 연결 성공 (API 사용)' : 'YouTube 검색 폴백')
                        : 'YouTube Music 검색 연결 (API 미사용)',
                    'Music Player Test [v4.0]',
                    { timeOut: 5000 }
                );
                renderCard(parsed, videoInfo, { name2: 'Tester' }, currentSettings.cardStyle || 'chip', false);
                $('#cmp-panel').removeClass('cmp-panel-open');
            } catch (error) {
                console.error('[' + EXTENSION_NAME + '] Test error:', error);
                toastr.error('Test failed: ' + (error?.message || error), 'Music Player Error');
            } finally {
                btn.html(prevHtml);
                btn.prop('disabled', false);
            }
        });

        if ($('#cmp-minimized-btn').length === 0) {
            $(document.body).append('<div id="cmp-minimized-btn"><i class="fa-solid fa-music"></i> Music</div>');
        }

        bindCardEvents();
        eventSource.on(event_types.MESSAGE_RECEIVED, onMessageReceived);
        console.log('[' + EXTENSION_NAME + '] Loaded v4.0');
    }

    function getConnectionProfiles() {
        if (!ConnectionManagerRequestService) return [];
        try {
            return ConnectionManagerRequestService.getSupportedProfiles();
        } catch {
            return [];
        }
    }

    function getSelectedConnectionProfile() {
        const profileId = getSettings().connectionProfileId || 'current';
        if (profileId === 'current') return null;
        return getConnectionProfiles().find(profile => profile.id === profileId) || null;
    }

    function populateConnectionProfileOptions() {
        const settings = getSettings();
        const $select =$('#cmp-connection-profile');
        const profiles = getConnectionProfiles();
        const selectedExists = settings.connectionProfileId === 'current'
            || profiles.some(profile => profile.id === settings.connectionProfileId);

        if (!selectedExists) {
            settings.connectionProfileId = 'current';
            saveSettingsDebounced();
        }

        $select.empty().append('<option value="current">Current SillyTavern Connection (Default)</option>');
        profiles.forEach(profile => {
            const model = profile.model ? ' · ' + profile.model : '';
            $select.append($('<option>', { value: profile.id, text: (profile.name || 'Unnamed Profile') + model }));
        });
        $select.val(settings.connectionProfileId || 'current');
        updateConnectionProfileHint();
    }

    function updateConnectionProfileHint() {
        const profile = getSelectedConnectionProfile();
        $('#cmp-connection-profile-hint').text(profile
            ? 'Music requests use profile "' + profile.name + '". Main chat connection is unchanged.'
            : 'Using the active SillyTavern API connection for recommendations.');
    }

    async function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            return await fetch(url, { ...options, signal: controller.signal });
        } finally {
            clearTimeout(timer);
        }
    }

    async function getAiResponse(prompt) {
        const s = getSettings();
        const provider = s.customApiProvider || 'main';

        if (s.connectionProfileId && s.connectionProfileId !== 'current') {
            if (!ConnectionManagerRequestService) {
                toastr.error('Connection profiles are not supported in this SillyTavern build.', 'Music Player Error');
                return null;
            }
            try {
                const response = await ConnectionManagerRequestService.sendRequest(
                    s.connectionProfileId,
                    prompt,
                    300,
                    { stream: false, extractData: true, includePreset: true, includeInstruct: true },
                );
                if (!response?.content) return null;
                return response.content;
            } catch (error) {
                console.error('[' + EXTENSION_NAME + '] Connection profile request failed:', error);
                toastr.error('Profile request failed: ' + (error?.message || error), 'Music Player API Error');
                return null;
            }
        }

        if (provider === 'main') {
            const { generateQuietPrompt } = SillyTavern.getContext();
            try {
                return await generateQuietPrompt(prompt);
            } catch (error) {
                console.error('[' + EXTENSION_NAME + '] Main API error:', error);
                toastr.error('Main API request failed: ' + (error?.message || error), 'Music Player API Error');
                return null;
            }
        }

        const key = s.customApiKey;
        const model = s.customApiModel;
        if (!key || !model) return null;

        try {
            if (provider === 'gemini') {
                const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
                const res = await fetchWithTimeout(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: prompt }] }],
                        generationConfig: { temperature: 0.7 }
                    })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || data.error) throw new Error(data?.error?.message || ('HTTP ' + res.status));
                return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
            }

            let endpoint = '';
            const headers = {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + key
            };

            if (provider === 'openrouter') {
                endpoint = 'https://openrouter.ai/api/v1/chat/completions';
                headers['HTTP-Referer'] = window.location.href;
                headers['X-Title'] = 'SillyTavern Music Player';
            } else if (provider === 'openai') {
                endpoint = 'https://api.openai.com/v1/chat/completions';
            } else if (provider === 'custom') {
                endpoint = s.customApiEndpoint;
                if (!endpoint) return null;
            }

            const res = await fetchWithTimeout(endpoint, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    model,
                    messages: [{ role: 'user', content: prompt }],
                    temperature: 0.7
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || data.error) throw new Error(data?.error?.message || ('HTTP ' + res.status));
            return data?.choices?.[0]?.message?.content || null;
        } catch (error) {
            console.error('[' + EXTENSION_NAME + '] Custom API Error:', error);
            return null;
        }
    }

    function parseJsonSafely(response) {
        const toText = (value) => {
            if (typeof value === 'string') return value;
            if (Array.isArray(value)) return value.map(toText).filter(Boolean).join('\n');
            if (!value || typeof value !== 'object') return '';
            if (value.text) return toText(value.text);
            if (typeof value.content === 'string') return value.content;
            if (value.content) return toText(value.content);
            if (value.message?.content) return toText(value.message.content);
            if (value.choices?.[0]?.message?.content) return toText(value.choices[0].message.content);
            return Object.values(value).map(toText).filter(Boolean).join('\n');
        };
        const cleanField = (value) => stripBrokenLinkDebris(String(value || '')
            .replace(/^[\s"'“”‘’*`]+|[\s"'“”‘’*`]+$/g, ''));
        const fromObject = (value, seen = new Set()) => {
            if (!value || typeof value !== 'object' || seen.has(value)) return null;
            seen.add(value);
            if (Array.isArray(value)) {
                for (const item of value) {
                    const candidate = fromObject(item, seen);
                    if (candidate) return candidate;
                }
                return null;
            }
            const title = cleanField(value.title ?? value.song ?? value.track ?? value.곡명 ?? value.제목);
            const artist = cleanField(value.artist ?? value.singer ?? value.아티스트 ?? value.가수);
            if (title) return { title, artist, reason: cleanField(value.reason ?? value.이유 ?? '') };
            for (const item of Object.values(value)) {
                const candidate = fromObject(item, seen);
                if (candidate) return candidate;
            }
            return null;
        };

        const objectCandidate = fromObject(response);
        if (objectCandidate) return objectCandidate;
        let text = toText(response);
        if (!text && response && typeof response === 'object') {
            try { text = JSON.stringify(response); } catch { /* noop */ }
        }
        const clean = text.replace(/```(?:json)?/gi, '').trim();
        if (!clean) return null;

        try {
            const start = clean.indexOf('{');
            const end = clean.lastIndexOf('}');
            if (start !== -1 && end !== -1) {
                const parsed = JSON.parse(clean.slice(start, end + 1));
                const title = cleanField(parsed?.title);
                const artist = cleanField(parsed?.artist);
                if (title) return { title, artist, reason: cleanField(parsed?.reason) };
            }
        } catch { /* fallback below */ }

        const looseTitle = clean.match(/["']?(?:title|song|track|곡명|제목)["']?\s*[:：]\s*["']?([^"'\n,}]+)["']?/i)?.[1];
        const looseArtist = clean.match(/["']?(?:artist|singer|아티스트|가수)["']?\s*[:：]\s*["']?([^"'\n,}]+)["']?/i)?.[1];
        if (looseTitle) return { title: cleanField(looseTitle), artist: cleanField(looseArtist), reason: '' };

        const direct = clean.match(/^\s*(?:🎵\s*)?(.+?)\s*[-–—]\s*(.+?)(?:\n|$)/m);
        if (direct) return { title: cleanField(direct[1]), artist: cleanField(direct[2]), reason: '' };

        const fallbackTitle = clean.split('\n').map(line => line.trim()).find(Boolean);
        return fallbackTitle ? { title: cleanField(fallbackTitle).slice(0, 100), artist: '', reason: '' } : null;
    }

    async function onMessageReceived(messageIdOrData) {
        const s = getSettings();
        if (!s?.enabled || isProcessing) return;

        const now = Date.now();
        if (now - lastCardTime < s.cooldownMinutes * 60 * 1000) return;

        const context = SillyTavern.getContext();
        const messages = context?.chat;
        if (!messages?.length) return;

        const eventMessageId = typeof messageIdOrData === 'object' && messageIdOrData !== null
            ? (messageIdOrData.messageId ?? messageIdOrData.message_id ?? messageIdOrData.index)
            : messageIdOrData;
        const messageIndex = Number(eventMessageId);
        const targetIndex = Number.isInteger(messageIndex) ? messageIndex : messages.length - 1;
        const lastMsg = messages[targetIndex];
        if (!lastMsg || lastMsg.is_user) return;

        const text = lastMsg.mes || '';
        const msgKey = targetIndex + ':' + text.slice(0, 60);
        if (msgKey === lastProcessedMsgKey) return;

        const triggered = await checkTrigger(text, s.triggerSensitivity, context);
        if (!triggered) return;

        isProcessing = true;
        lastProcessedMsgKey = msgKey;

        try {
            const musicInfo = await requestMusic(text, context);
            if (!musicInfo) return;

            const videoInfo = await searchYouTube(musicInfo, s.youtubeApiKey);
            if (!hasArtistName(musicInfo.artist)) {
                musicInfo.artist = videoInfo.channelTitle || 'Unknown Artist';
            }
            renderCard(musicInfo, videoInfo, context, s.cardStyle || 'chip');
            lastCardTime = Date.now();
        } catch (err) {
            console.error('[' + EXTENSION_NAME + '] Loop error:', err);
        } finally {
            isProcessing = false;
        }
    }

    async function checkTrigger(text, sensitivity, context) {
        const lower = text.toLowerCase();
        const count = TRIGGER_PATTERNS.filter(pattern => lower.includes(pattern.toLowerCase())).length;
        if (sensitivity === 'very-high') return text.trim().length > 0;
        if (sensitivity === 'high') {
            if (count >= 1) return true;
            try {
                const charName = context.name2 || 'Character';
                const prompt = 'Message from "' + charName + '":\n"' + text + '"\nDoes the emotion, mood, setting, action, or shift in relationship fit a music card? Reply strictly with "yes" or "no".';
                const res = await getAiResponse(prompt);
                return res?.toLowerCase().includes('yes') ?? false;
            } catch {
                return false;
            }
        }
        if (sensitivity === 'very-low') return count >= 3;
        if (sensitivity === 'low') return count >= 2;
        return count >= 1;
    }

    async function requestMusic(text, context) {
        const charName = context.name2 || 'Character';
        const userName = context.name1 || 'User';
        const s = getSettings();
        const recentCount = clampRecentMessageCount(s.recentMessageCount);
        const recentChat = (context.chat || [])
            .slice(-recentCount)
            .map(m => (m.is_user ? userName : charName) + ': ' + m.mes)
            .join('\n');

        const preferences = [
            s.preferredMusic ? 'Preferred: ' + s.preferredMusic : '',
            s.avoidMusic ? 'Avoid: ' + s.avoidMusic : '',
        ].filter(Boolean).join('\n');

        const recentSongs = getRecentSongs(50);
        const bannedSongs = recentSongs.length
            ? '\n[Recently recommended — NEVER repeat]\n' + recentSongs.map(song => '- ' + song.title + ' — ' + song.artist).join('\n') + '\n'
            : '';

        const prompt =
            'You are a music director selecting 1 fitting background song for the provided fictional scene.\n\n'
            + '[Scene]\nRecent conversation between ' + userName + ' and "' + charName + '":\n---\n' + recentChat + '\n---\n'
            + (preferences ? '\n[User Taste]\n' + preferences + '\n' : '')
            + bannedSongs
            + '\n[Selection Rules]\n'
            + '1. Read the ROOM, not a keyword: Judge the overall mood, pacing, tension, time/place, and subtext. Never pick a song just because one word matches (e.g., blushing ≠ bubbly pop, rain ≠ generic breakup ballad).\n'
            + '2. Match the energy level:\n'
            + '   - Calm / intimate / reflective → warm, subtle, mid-to-slow tempo.\n'
            + '   - Tense / dramatic / dark → atmospheric, driving, moody, or cinematic.\n'
            + '   - Lighthearted / witty / playful → groovy, stylish, upbeat without being noisy.\n'
            + '   - Action / chaotic / high energy → sharp, kinetic, modern beat or slick rock/electronic.\n'
            + '3. Favor stylish, well-curated tracks across genres: modern Pop, K-Pop, Indie, Alternative, R&B, Soul, Lo-fi, Jazz, Classical, Instrumental, Cinematic, or tasteful Electronic. Lyricless/instrumental tracks (e.g., piano, strings, jazz, classical, ambient score) are fully welcome when they fit the scene.\n'
            + '4. STRICTLY FORBIDDEN (unless explicitly requested by the scene itself):\n'
            + '   - Trot (트로트), traditional oldies, or outdated cheesy ballads.\n'
            + '   - 80s rock, classic dad rock, heavy metal, or dated retro anthems.\n'
            + '   - Generic hyper-bubblegum idol pop or viral TikTok tracks that clash with the scene\'s tone.\n'
            + '5. If the scene explicitly names a song or artist to play, pick that exact song. Otherwise pick 1 real, officially released song (never invent titles or artists).\n'
            + '6. Never repeat any song from [Recently recommended], even with minor spelling differences.\n'
            + '7. Use official original spelling for YouTube search (no translations, romanizations, or extra subtitles).\n'
            + '8. Prioritize [User Taste] "Preferred" and strictly avoid anything matching "Avoid".\n\n'
            + 'Reply with JSON only. No markdown or extra text.\n'
            + '{"title":"Song Title","artist":"Artist Name","reason":"short reason under 10 words"}';

        try {
            const res = await getAiResponse(prompt);
            if (!res) return null;
            let music = parseJsonSafely(res);
            if (!music) return null;
            music = await completeArtistName(music);
            if (!isDuplicateSong(music)) return music;

            const retry = await getAiResponse(prompt + '\n\n"' + music.title + ' — ' + music.artist + '" is in the recent list. Pick a different real song and reply with JSON only.');
            const alternate = retry ? parseJsonSafely(retry) : null;
            if (!alternate) return null;
            const completedAlternate = await completeArtistName(alternate);
            return !isDuplicateSong(completedAlternate) ? completedAlternate : null;
        } catch (err) {
            console.error('[' + EXTENSION_NAME + '] Request failed:', err);
            return null;
        }
    }

    function normalizeSongPart(value) {
        return String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    }

    function hasArtistName(value) {
        return Boolean(String(value || '').trim());
    }

    function extractArtistName(response) {
        const text = typeof response === 'string' ? response : String(response || '');
        if (!text.trim()) return '';
        try {
            const start = text.indexOf('{');
            const end = text.lastIndexOf('}');
            if (start !== -1 && end !== -1) {
                const artist = JSON.parse(text.slice(start, end + 1))?.artist;
                if (hasArtistName(artist)) return String(artist).trim();
            }
        } catch { /* noop */ }
        return text.match(/["']?(?:artist|singer|아티스트|가수)["']?\s*[:：]\s*["']?([^"'\n,}]+)["']?/i)?.[1]?.trim() || '';
    }

    async function completeArtistName(music) {
        if (!music || hasArtistName(music.artist)) return music;
        try {
            const response = await getAiResponse('Return only the official original artist name for "' + music.title + '" as JSON: {"artist":"Artist Name"}');
            const artist = extractArtistName(response);
            if (artist) music.artist = artist;
        } catch (error) {
            console.warn('[' + EXTENSION_NAME + '] Artist lookup failed:', error);
        }
        return music;
    }

    function isDuplicateSong(song) {
        const title = normalizeSongPart(song?.title);
        const artist = normalizeSongPart(song?.artist);
        return getRecentSongs(50).some(item =>
            normalizeSongPart(item.title) === title && normalizeSongPart(item.artist) === artist
        );
    }

    function getRecentSongs(limit = 10) {
        const history = getSettings().songHistory;
        return Array.isArray(history) ? history.slice(-limit).reverse() : [];
    }

    function rememberSong(musicInfo, videoInfo) {
        if (!musicInfo?.title) return;
        const settings = getSettings();
        const history = Array.isArray(settings.songHistory) ? settings.songHistory : [];
        const titleNorm = normalizeSongPart(musicInfo.title);
        const artistNorm = normalizeSongPart(musicInfo.artist);
        const filtered = history.filter(item =>
            !(normalizeSongPart(item.title) === titleNorm && normalizeSongPart(item.artist) === artistNorm)
        );
        filtered.push({
            title: stripBrokenLinkDebris(musicInfo.title),
            artist: stripBrokenLinkDebris(musicInfo.artist || ''),
            watchUrl: videoInfo?.watchUrl || '',
            playedAt: Date.now(),
        });
        settings.songHistory = filtered.slice(-50);
        saveSettingsDebounced();
    }

    function parseApiKeys(raw) {
        return String(raw || '')
            .split(/[\n,]+/)
            .map(k => k.trim())
            .filter(Boolean);
    }

    function getPtDateKey() {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Los_Angeles',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(new Date());
    }

    function getExhaustedKeySet() {
        const s = getSettings();
        const today = getPtDateKey();
        if (!s.youtubeQuotaState || s.youtubeQuotaState.date !== today) {
            s.youtubeQuotaState = { date: today, exhausted: [] };
            saveSettingsDebounced();
        }
        return new Set(s.youtubeQuotaState.exhausted);
    }

    function markKeyExhausted(key) {
        const s = getSettings();
        const set = getExhaustedKeySet();
        set.add(key);
        s.youtubeQuotaState.exhausted = [...set];
        saveSettingsDebounced();
    }

    async function searchYouTube(musicInfo, rawApiKeys) {
        const settings = getSettings();
        const target = settings.playbackTarget || 'ytmusic';
        const queryText = stripBrokenLinkDebris([musicInfo?.title, musicInfo?.artist].filter(Boolean).join(' '));
        const fallback = {
            videoId: null,
            watchUrl: buildSearchUrl(queryText, target),
            thumbnail: null,
            channelTitle: '',
        };

        // YouTube Music 모드면 API 키를 전혀 쓰지 않고 바로 검색 URL 반환
        if (target === 'ytmusic') {
            return fallback;
        }

        // YouTube 모드: 원본과 동일하게 API로 videoId + 썸네일 조회
        const keys = parseApiKeys(rawApiKeys);
        if (!keys.length) return fallback;

        const exhausted = getExhaustedKeySet();
        const candidates = keys.filter(k => !exhausted.has(k));
        if (!candidates.length) return fallback;

        for (const key of candidates) {
            try {
                const url = '[https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=1&q=](https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=1&q=)' + encodeURIComponent(queryText || 'music') + '&key=' + encodeURIComponent(key);
                const res = await fetchWithTimeout(url, {}, 10000);
                const data = await res.json().catch(() => ({}));

                const reason = data?.error?.errors?.[0]?.reason || '';
                const isQuotaError =
                    (res.status === 403 && (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded')) ||
                    res.status === 429;

                if (isQuotaError) {
                    markKeyExhausted(key);
                    continue;
                }

                if (!res.ok || data.error) continue;

                const item = data.items?.[0];
                const videoId = item?.id?.videoId;
                if (!videoId) return fallback;

                const thumbs = item?.snippet?.thumbnails || {};
                return {
                    videoId,
                    watchUrl: '[https://www.youtube.com/watch?v=](https://www.youtube.com/watch?v=)' + encodeURIComponent(videoId),
                    thumbnail: thumbs.medium?.url || thumbs.high?.url || thumbs.default?.url || null,
                    channelTitle: item?.snippet?.channelTitle || '',
                };
            } catch {
                // 다음 키 또는 검색 폴백으로 이동
            }
        }

        return fallback;
    }

    function normalizeMusicUrl(rawUrl, fallbackQuery = '') {
        const cleanQuery = stripBrokenLinkDebris(fallbackQuery);
        let cleaned = String(rawUrl || '').trim();

        if (!cleaned || cleaned === '#' || /\]\s*\(\s*https?:\/\//i.test(cleaned) || cleaned.indexOf('search?q=$') !== -1 || cleaned.indexOf('{q}') !== -1) {
            return buildSearchUrl(cleanQuery);
        }

        cleaned = cleaned.replace(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/+/i, '');
        if (cleaned.startsWith('//')) cleaned = 'https:' + cleaned;
        if (!/^https?:\/\//i.test(cleaned)) {
            cleaned = 'https://' + cleaned.replace(/^\/+/, '');
        }

        try {
            const parsed = new URL(cleaned);
            const host = parsed.hostname.toLowerCase();
            const allowed =
                host === 'music.youtube.com' ||
                host.endsWith('.music.youtube.com') ||
                host === '[www.youtube.com](https://www.youtube.com)' ||
                host === 'm.youtube.com' ||
                host === 'youtube.com' ||
                host === 'youtu.be';
            if (!allowed) return buildSearchUrl(cleanQuery);
            parsed.protocol = 'https:';
            return parsed.toString();
        } catch {
            return buildSearchUrl(cleanQuery);
        }
    }

    function applyWidgetPositionAndScale() {
        const s = getSettings();
        const $container = $('#cmp-floating-container');
        if (!$container.length) return;

        const scale = clampScale(s.widgetScale);
        $container.css('transform', `scale(${scale})`);

        const pos = s.widgetPosition;
        if (pos && pos.version === 4 && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
            const rect = $container[0].getBoundingClientRect();
            const marginX = 8 / window.innerWidth;
            const marginY = 8 / window.innerHeight;
            const maxX = Math.max(marginX, 1 - rect.width / window.innerWidth - marginX);
            const maxY = Math.max(marginY, 1 - rect.height / window.innerHeight - marginY);
            const x = Math.max(marginX, Math.min(maxX, pos.x));
            const y = Math.max(marginY, Math.min(maxY, pos.y));
            $container.css({ left: `${x * 100}%`, top: `${y * 100}%`, right: 'auto', bottom: 'auto' });
        } else {
            const rect = $container[0].getBoundingClientRect();
            const leftPx = Math.max(8, (window.innerWidth - rect.width) / 2);
            $container.css({ left: `${leftPx}px`, top: '65px', right: 'auto', bottom: 'auto' });
        }
    }

    function renderCard(musicInfo, videoInfo, context, style, recordHistory = true) {
        const settings = getSettings();
        const target = settings.playbackTarget || 'ytmusic';
        const charName = context?.name2 || 'Character';
        const cardId = 'cmp-card-' + Date.now();
        const fallbackQuery = stripBrokenLinkDebris([musicInfo?.title, musicInfo?.artist].filter(Boolean).join(' '));
        const watchUrl = normalizeMusicUrl(videoInfo?.watchUrl, fallbackQuery);
        const thumb = target === 'youtube' ? (videoInfo?.thumbnail || null) : null;

        const historyBtn = '<button class="music-card-history" title="Recent tracks" aria-label="Recent tracks"><i class="fa-solid fa-clock-rotate-left"></i></button>';
        const minBtn = '<button class="music-card-minimize" title="Minimize">−</button>';
        const closeBtn = '<button class="music-card-close" data-id="' + cardId + '" title="Close">✕</button>';
        const playBtn = '<button class="music-card-play" data-url="' + escapeHtml(watchUrl) + '" data-query="' + escapeHtml(fallbackQuery) + '" title="' + (target === 'youtube' ? 'Open in YouTube' : 'Open in YouTube Music') + '">▶</button>';
        const controls = '<div class="music-card-controls">' + historyBtn + playBtn + minBtn + closeBtn + '</div>';

        const titleEsc = escapeHtml(stripBrokenLinkDebris(musicInfo?.title || ''));
        const artistEsc = escapeHtml(stripBrokenLinkDebris(musicInfo?.artist || ''));
        const thumbEsc = thumb ? escapeHtml(String(thumb).trim()) : '';
        let innerCard = '';

        if (style === 'chip') {
            const artHtml = thumbEsc
                ? '<img class="chip-cover" src="' + thumbEsc + '" alt="" />'
                : '<span class="chip-dot"></span>';
            innerCard = '<div class="music-card-chip">' + artHtml + '<div class="chip-info"><span class="chip-title">' + titleEsc + '</span><span class="chip-sep">·</span><span class="chip-artist">' + artistEsc + '</span></div>' + controls + '</div>';
        } else if (style === 'strip') {
            const artHtml = thumbEsc
                ? '<img class="strip-cover" src="' + thumbEsc + '" alt="" />'
                : '<div class="strip-bar"></div>';
            innerCard = '<div class="music-card-strip">' + artHtml + '<div class="strip-info"><div class="strip-title">' + titleEsc + '</div><div class="strip-artist">' + artistEsc + '</div></div>' + controls + '</div>';
        } else if (style === 'cassette') {
            innerCard = '<div class="music-card-cassette"><div class="cassette-reel cassette-reel-left"></div><div class="cassette-info"><div class="cassette-label">MIXTAPE</div><div class="cassette-title">' + titleEsc + '</div><div class="cassette-artist">' + artistEsc + '</div></div><div class="cassette-reel cassette-reel-right"></div>' + controls + '</div>';
        } else if (style === 'minimal') {
            const artHtml = thumbEsc
                ? '<img class="minimal-cover" src="' + thumbEsc + '" alt="" />'
                : '<div class="minimal-cover minimal-cover-placeholder"><i class="fa-solid fa-music"></i></div>';
            innerCard = '<div class="music-card-minimal">' + artHtml + '<div class="minimal-info"><div class="minimal-title">' + titleEsc + '</div><div class="minimal-artist">' + artistEsc + '</div></div>' + controls + '</div>';
        } else if (style === 'neon') {
            const artHtml = thumbEsc
                ? '<img class="aurora-cover" src="' + thumbEsc + '" alt="" />'
                : '<div class="aurora-cover aurora-cover-placeholder"><i class="fa-solid fa-music"></i></div>';
            innerCard = '<div class="music-card-aurora"><div class="aurora-art">' + artHtml + '</div><div class="aurora-info"><div class="aurora-label"><span></span> NOW PLAYING</div><div class="aurora-title">' + titleEsc + '</div><div class="aurora-artist">' + artistEsc + '</div></div>' + controls + '</div>';
        } else if (style === 'deck') {
            const artHtml = thumbEsc
                ? '<img class="studio-cover" src="' + thumbEsc + '" alt="" />'
                : '<div class="studio-cover studio-cover-placeholder"><i class="fa-solid fa-compact-disc"></i></div>';
            innerCard = '<div class="music-card-studio"><div class="studio-art">' + artHtml + '<div class="studio-vinyl"></div></div><div class="studio-info"><div class="studio-label">SELECTED TRACK</div><div class="studio-title">' + titleEsc + '</div><div class="studio-artist">' + artistEsc + '</div></div>' + controls + '</div>';
        } else if (style === 'retro') {
            innerCard = '<div class="music-card-ipod"><div class="ipod-icon">🎵</div><div class="ipod-screen"><div class="ipod-text"><b>' + titleEsc + '</b> — ' + artistEsc + '</div></div>' + controls + '</div>';
        } else if (style === 'text') {
            innerCard = '<div class="music-card-airpods"><div class="airpods-icon"><i class="fa-solid fa-headphones"></i></div><div class="airpods-screen"><div class="airpods-text"><b>' + titleEsc + '</b> — ' + artistEsc + '</div></div>' + controls + '</div>';
        } else if (style === 'mini') {
            const artHtml = thumbEsc
                ? '<img class="lp-cover" src="' + thumbEsc + '" alt="" />'
                : '<div class="lp-cover placeholder"><i class="fa-solid fa-music"></i></div>';
            innerCard = '<div class="music-card-lp"><div class="lp-container">' + artHtml + '<div class="lp-hole"></div></div><div class="lp-info"><div class="lp-title">' + titleEsc + '</div><div class="lp-artist">' + artistEsc + '</div></div>' + controls + '</div>';
        } else {
            const artHtml = thumbEsc
                ? '<img class="music-card-thumbnail" src="' + thumbEsc + '" alt="" />'
                : '<div class="music-card-thumbnail-placeholder"><i class="fa-solid fa-music"></i></div>';
            innerCard = '<div class="music-card">' + artHtml + '<div class="music-card-info"><div class="music-card-label">' + escapeHtml(charName) + ' · NOW PLAYING</div><div class="music-card-title">' + titleEsc + '</div><div class="music-card-artist">' + artistEsc + '</div></div>' + controls + '</div>';
        }

        const card =
            '<div class="music-card-wrapper cmp-widget-shell" id="' + cardId + '">' +
                '<div class="music-card-drag" title="Drag to move"></div>' +
                innerCard +
                '<div class="cmp-resize-handle" title="Drag to resize">⤢</div>' +
            '</div>';

        if ($('#cmp-floating-container').length === 0) {
            $(document.body).append('<div id="cmp-floating-container" style="display:none;"></div>');
        }
        $('#cmp-minimized-btn').hide();
        $('#cmp-floating-container')
            .stop(true, true)
            .html(card)
            .css({ display: 'flex', visibility: 'visible', opacity: 1 })
            .show();

        applyWidgetPositionAndScale();

        if (recordHistory) rememberSong({ ...musicInfo, title: musicInfo?.title || '', artist: musicInfo?.artist || '' }, { ...videoInfo, watchUrl });
    }

    function renderHistoryPopover() {
        const songs = getRecentSongs(10);
        const target = getSettings().playbackTarget || 'ytmusic';
        const list = songs.length
            ? songs.map((song, idx) => {
                const query = stripBrokenLinkDebris([song?.title, song?.artist].filter(Boolean).join(' '));
                const safeUrl = target === 'youtube'
                    ? normalizeMusicUrl(song?.watchUrl, query)
                    : buildSearchUrl(query, 'ytmusic');
                return '<a class="cmp-history-item" href="' + escapeHtml(safeUrl) + '" target="_blank" rel="noopener noreferrer"><span class="cmp-history-num">' + (idx + 1) + '</span><span><b>' + escapeHtml(stripBrokenLinkDebris(song?.title || '')) + '</b><small>' + escapeHtml(stripBrokenLinkDebris(song?.artist || '')) + '</small></span></a>';
            }).join('')
            : '<div class="cmp-history-empty">No tracks recommended yet.</div>';
        $('.cmp-history-popover').remove();
        $('#cmp-floating-container').append('<div class="cmp-history-popover"><div class="cmp-history-heading">Recent Tracks <span>Last 10</span></div>' + list + '</div>');
        const $popover = $('.cmp-history-popover');
        if ($popover[0].getBoundingClientRect().bottom > window.innerHeight - 8) {
            $popover.addClass('cmp-history-popover-up');
        }
    }

    function escapeHtml(str) {
        if (!str) return '';
        return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function bindCardEvents() {
        $(document).off('click.cmpClose').on('click.cmpClose', '.music-card-close', function () {
            const cardId = $(this).attr('data-id');
            $('.cmp-history-popover').remove();
            $('#' + cardId).fadeOut(180, function () { $(this).remove(); });
            $('#cmp-minimized-btn').hide();
            $('#cmp-floating-container').hide();
        });

        $(document).off('click.cmpMin').on('click.cmpMin', '.music-card-minimize', function () {
            $('.cmp-history-popover').remove();
            $('#cmp-floating-container').fadeOut(180, function () {
                $('#cmp-minimized-btn').fadeIn(180);
            });
        });

        $(document).off('click.cmpPlay').on('click.cmpPlay', '.music-card-play', function (event) {
            event.preventDefault();
            event.stopPropagation();

            const rawUrl = $(this).attr('data-url');
            const fallbackQuery = $(this).attr('data-query') || '';
            const targetUrl = normalizeMusicUrl(rawUrl, fallbackQuery);

            const link = document.createElement('a');
            link.href = targetUrl;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            document.body.appendChild(link);
            link.click();
            link.remove();
        });

        $(document).off('click.cmpHistory').on('click.cmpHistory', '.music-card-history', function (event) {
            event.stopPropagation();
            const popover = $('.cmp-history-popover');
            if (popover.length) popover.remove();
            else renderHistoryPopover();
        });

        $(document).off('click.cmpMinBtn').on('click.cmpMinBtn', '#cmp-minimized-btn', function () {
            $(this).fadeOut(180, function () {
                $('#cmp-floating-container').css('display', 'flex').hide().fadeIn(180);
                applyWidgetPositionAndScale();
            });
        });

        // 모바일/PC 공통 상단 바 드래그 이동
        $(document).off('pointerdown.cmpDrag').on('pointerdown.cmpDrag', '.music-card-drag', function (event) {
            const pointerEvent = event.originalEvent || event;
            event.preventDefault();
            event.stopPropagation();

            const $container = $('#cmp-floating-container');
            const handle = event.currentTarget;
            const container = $container[0];
            const startRect = container.getBoundingClientRect();
            const offsetX = pointerEvent.clientX - startRect.left;
            const offsetY = pointerEvent.clientY - startRect.top;
            let hasMoved = false;

            handle.setPointerCapture?.(pointerEvent.pointerId);

            const move = (moveEvent) => {
                moveEvent.preventDefault();
                hasMoved = true;
                $(handle).addClass('is-dragging');
                const maxLeft = Math.max(8, window.innerWidth - startRect.width - 8);
                const maxTop = Math.max(8, window.innerHeight - startRect.height - 8);
                const nextLeft = Math.max(8, Math.min(maxLeft, moveEvent.clientX - offsetX));
                const nextTop = Math.max(8, Math.min(maxTop, moveEvent.clientY - offsetY));
                $container.css({ left: `${nextLeft}px`, top: `${nextTop}px`, right: 'auto', bottom: 'auto' });
            };

            const end = () => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', end);
                window.removeEventListener('pointercancel', end);
                if (hasMoved) {
                    const next = container.getBoundingClientRect();
                    getSettings().widgetPosition = {
                        x: Math.max(0, Math.min(1, next.left / window.innerWidth)),
                        y: Math.max(0, Math.min(1, next.top / window.innerHeight)),
                        version: 4,
                    };
                    saveSettingsDebounced();
                }
                $('.music-card-drag').removeClass('is-dragging');
            };

            window.addEventListener('pointermove', move, { passive: false });
            window.addEventListener('pointerup', end, { once: true });
            window.addEventListener('pointercancel', end, { once: true });
        });

        // 모바일/PC 공통 우측 하단 크기 조절
        $(document).off('pointerdown.cmpResize').on('pointerdown.cmpResize', '.cmp-resize-handle', function (event) {
            const pointerEvent = event.originalEvent || event;
            event.preventDefault();
            event.stopPropagation();

            const $container = $('#cmp-floating-container');
            const handle = event.currentTarget;
            const startX = pointerEvent.clientX;
            const startY = pointerEvent.clientY;
            const startScale = clampScale(getSettings().widgetScale);
            let currentScale = startScale;

            handle.setPointerCapture?.(pointerEvent.pointerId);

            const move = (moveEvent) => {
                moveEvent.preventDefault();
                const delta = (moveEvent.clientX - startX + moveEvent.clientY - startY) / 260;
                currentScale = clampScale(startScale + delta);
                $container.css('transform', `scale(${currentScale})`);
            };

            const end = () => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', end);
                window.removeEventListener('pointercancel', end);
                getSettings().widgetScale = currentScale;
                saveSettingsDebounced();
            };

            window.addEventListener('pointermove', move, { passive: false });
            window.addEventListener('pointerup', end, { once: true });
            window.addEventListener('pointercancel', end, { once: true });
        });
    }

    initExtension();
})();
