/**
 * Character Music 시그니처 Player
 * v2.7 - 중복 방지, 최근 재생 목록, 카드 디자인 확장
 */

(async function () {
    const {
        eventSource,
        event_types,
        extensionSettings: extension_settings,
        saveSettingsDebounced,
        ConnectionManagerRequestService,
    } = SillyTavern.getContext();

    const EXTENSION_NAME = 'character-music-player';

    // 🟢 커스텀 API를 위한 기본 설정값 추가
    const DEFAULT_SETTINGS = Object.freeze({
        enabled: true,
        youtubeApiKey: '',
        cooldownMinutes: 3,
        triggerSensitivity: 'high',
        triggerSensitivityVersion: 2,
        cardStyle: 'full',
        connectionProfileId: 'current',
        avoidMusic: '',
        preferredMusic: '',
        customApiProvider: 'main', // main, openrouter, gemini, openai, custom
        customApiKey: '',
        customApiModel: '',
        customApiEndpoint: '',
        songHistory: [],
        widgetPosition: null
    });

    const TRIGGER_PATTERNS = [
        '분노','화가','격분','열받','짜증','슬픔','눈물','울음','설렘','두근','흥분','황홀','절망','그리움','외로움','쓸쓸','긴장','두려움',
        '음악','노래','곡','멜로디','리듬','흥얼','콧노래','듣고 있','틀어','플레이리스트','이어폰','헤드폰','BGM','피아노','기타','연주',
        '새벽','늦은 밤','저녁 노을','황혼','달빛','빗소리','비가 내리','눈이 내리','드라이브','산책','카페','침대','잠들기 전','귀갓길',
        '위로','힐링','추억','에어팟','스피커','오디오','재생','뮤직',
        '좋아','행복','웃음','미소','포근','따뜻','편안','평화','감동','감성','낭만','로맨틱','사랑','고백','키스','데이트',
        '우울','허무','공허','지쳤','피곤','힘들','아프','괴로','답답','불안','초조','걱정','미안','후회','이별',
        '바람','하늘','별','밤하늘','아침','햇살','구름','파도','바다','숲','꽃','향기','계절','봄','여름','가을','겨울',
        '조용','고요','분위기','순간','장면','마음','기분','생각','꿈','잠','휴식','쉼','여행','길을 걷','창밖'
    ];

    let lastCardTime = 0;
    let isProcessing = false;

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
            if (!Object.hasOwn(s, k)) s[k] = v;
        }
        return s;
    }

    async function initExtension() {
        const s = getSettings();
        const htmlText = await $.get(`scripts/extensions/third-party/${EXTENSION_NAME}/settings.html`);
        const $html = $(htmlText);

        $('body').append($html.filter('#cmp-panel'));

        setTimeout(() => {
            const menuBtn = $html.filter('#cmp-open-btn-wrapper').html();
            $('#options').append(menuBtn);
            
            $('#cmp-open-btn').on('click', function (e) {
                e.stopPropagation();
                const panel = $('#cmp-panel');
                if (panel.hasClass('cmp-panel-open')) {
                    panel.removeClass('cmp-panel-open');
                } else {
                    panel.addClass('cmp-panel-open');
                    $('#options').hide();
                    $('#options_button').removeClass('active');
                    if ($(window).width() <= 800) {
                        $('#left-nav').removeClass('mobileslide');
                        $('.nav-overlay').click();
                    }
                }
            });
        }, 1000);

        $('#cmp-panel-close').on('click', () => $('#cmp-panel').removeClass('cmp-panel-open'));

        $(document).on('click', function(e) {
            if ($('#cmp-panel').hasClass('cmp-panel-open')) {
                if (!$(e.target).closest('#cmp-panel').length && !$(e.target).closest('#cmp-open-btn').length) {
                    $('#cmp-panel').removeClass('cmp-panel-open');
                }
            }
        });

        // 기본 UI 이벤트 바인딩
        $('#cmp-enabled').prop('checked', s.enabled).on('change', function () { getSettings().enabled = this.checked; saveSettingsDebounced(); });
        $('#cmp-apikey').val(s.youtubeApiKey || '').on('input', function () { getSettings().youtubeApiKey = this.value.trim(); saveSettingsDebounced(); });
        $('#cmp-cooldown').val(s.cooldownMinutes).on('input', function () { getSettings().cooldownMinutes = parseInt(this.value) || 3; saveSettingsDebounced(); });
        $('#cmp-sensitivity').val(s.triggerSensitivity).on('change', function () { getSettings().triggerSensitivity = this.value; saveSettingsDebounced(); });
        $('#cmp-cardstyle').val(s.cardStyle || 'full').on('change', function () { getSettings().cardStyle = this.value; saveSettingsDebounced(); });

        // 음악 추천만 별도 API 연결 프로필로 보낼 수 있다.
        populateConnectionProfileOptions();
        $('#cmp-connection-profile').on('change', function () {
            getSettings().connectionProfileId = this.value;
            saveSettingsDebounced();
            updateConnectionProfileHint();
        });
        $('#cmp-refresh-profiles').on('click', () => {
            populateConnectionProfileOptions();
            toastr.info('API 연결 프로필 목록을 새로 불러왔습니다.', 'Music Player');
        });
        $('#cmp-avoid-music').val(s.avoidMusic || '').on('input', function () { getSettings().avoidMusic = this.value.trim(); saveSettingsDebounced(); });
        $('#cmp-preferred-music').val(s.preferredMusic || '').on('input', function () { getSettings().preferredMusic = this.value.trim(); saveSettingsDebounced(); });

        $('#cmp-help-toggle').on('click', () => $('#cmp-help-box').slideToggle(200));
        $('#cmp-ai-help-toggle').on('click', () => $('#cmp-ai-box').slideToggle(200));

        // 🟢 신규: 커스텀 API 설정 바인딩
        function toggleCustomFields(val) {
            if (val === 'main') {
                $('#cmp-custom-fields').hide();
            } else {
                $('#cmp-custom-fields').css('display', 'flex');
                if (val === 'custom') $('#cmp-api-endpoint').show();
                else $('#cmp-api-endpoint').hide();
            }
        }
        
        $('#cmp-api-provider').val(s.customApiProvider || 'main').on('change', function() {
            getSettings().customApiProvider = this.value;
            saveSettingsDebounced();
            toggleCustomFields(this.value);
        });
        $('#cmp-api-key').val(s.customApiKey).on('input', function() { getSettings().customApiKey = this.value.trim(); saveSettingsDebounced(); });
        $('#cmp-api-model').val(s.customApiModel).on('input', function() { getSettings().customApiModel = this.value.trim(); saveSettingsDebounced(); });
        $('#cmp-api-endpoint').val(s.customApiEndpoint).on('input', function() { getSettings().customApiEndpoint = this.value.trim(); saveSettingsDebounced(); });
        
        toggleCustomFields(s.customApiProvider || 'main');

        // 테스트 버튼
        $('#cmp-test-btn').on('click', async function () {
            const btn = $(this);
            btn.html('<i class="fa-solid fa-spinner fa-spin"></i> 연결 중...');
            btn.prop('disabled', true);
            
            const dummyPrompt = `이건 시스템 테스트야. 무조건 아래 JSON 형식으로만 답해.\n{"title":"테스트 곡 제목","artist":"테스트 가수","reason":"연결 성공!"}`;
            try {
                const resText = await getAiResponse(dummyPrompt);
                if (!resText) {
                    toastr.error("API 응답이 없거나 키/모델명이 잘못되었습니다.", "Music Player 오류");
                    return;
                }
                const parsed = parseJsonSafely(resText);
                if (!parsed) {
                    toastr.warning("AI가 JSON 형식을 지키지 않았습니다.", "Music Player 경고");
                    return;
                }
                toastr.success("연결 성공! UI를 띄웁니다.", "Music Player");
                renderCard(parsed, { watchUrl: "https://youtube.com", thumbnail: null }, { name2: "테스터" }, getSettings().cardStyle || 'full', false);
                $('#cmp-panel').removeClass('cmp-panel-open');
            } catch (error) {
                toastr.error("오류 발생! 콘솔창을 확인하세요.", "Music Player 오류");
            } finally {
                btn.html('<i class="fa-solid fa-play"></i> 연결 테스트');
                btn.prop('disabled', false);
            }
        });

        if ($('#cmp-minimized-btn').length === 0) {
            $(document.body).append('<div id="cmp-minimized-btn"><i class="fa-solid fa-music"></i> 음악 펴기</div>');
        }

        eventSource.on(event_types.MESSAGE_RECEIVED, onMessageReceived);
        console.log(`[${EXTENSION_NAME}] 로드 완료 v2.7.3 (5단계 트리거·중복 방지·최근 목록) ✅`);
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
        const $select = $('#cmp-connection-profile');
        const profiles = getConnectionProfiles();
        const selectedExists = settings.connectionProfileId === 'current' || profiles.some(profile => profile.id === settings.connectionProfileId);
        if (!selectedExists) settings.connectionProfileId = 'current';

        $select.empty().append('<option value="current">현재 SillyTavern 연결 (기본)</option>');
        profiles.forEach(profile => {
            const model = profile.model ? ` · ${profile.model}` : '';
            $select.append($('<option>', { value: profile.id, text: `${profile.name || '이름 없는 프로필'}${model}` }));
        });
        $select.val(settings.connectionProfileId || 'current');
        updateConnectionProfileHint();
    }

    function updateConnectionProfileHint() {
        const profile = getSelectedConnectionProfile();
        $('#cmp-connection-profile-hint').text(profile
            ? `“${profile.name}” 프로필로 음악 추천만 요청합니다. 현재 채팅 연결은 바뀌지 않습니다.`
            : '현재 SillyTavern의 메인 API 연결로 음악을 추천합니다.');
    }

    // 🟢 [핵심] 독립된 API 통신 로직 (ST 메인망 완벽 우회)
    async function getAiResponse(prompt) {
        const s = getSettings();
        const provider = s.customApiProvider || 'main';

        if (s.connectionProfileId && s.connectionProfileId !== 'current') {
            if (!ConnectionManagerRequestService) {
                toastr.error('이 SillyTavern 버전에서는 API 연결 프로필을 사용할 수 없습니다.', 'Music Player');
                return null;
            }
            try {
                const response = await ConnectionManagerRequestService.sendRequest(
                    s.connectionProfileId,
                    prompt,
                    300,
                    { stream: false, extractData: true, includePreset: true, includeInstruct: true },
                );
                return response?.content || null;
            } catch (error) {
                console.error('[Music Player] Connection profile request failed:', error);
                toastr.error('선택한 API 연결 프로필로 음악 추천을 요청하지 못했습니다.', 'Music Player API 오류');
                return null;
            }
        }

        // 1. ST 메인 API 사용
        if (provider === 'main') {
            const { generateQuietPrompt } = SillyTavern.getContext();
            try { return await generateQuietPrompt(prompt); } catch (e) { return null; }
        }

        // 2. 커스텀 API 다이렉트 호출
        const key = s.customApiKey;
        const model = s.customApiModel;
        
        if (!key || !model) {
            toastr.warning("확장 설정에서 커스텀 API Key와 모델명을 모두 입력해주세요.", "Music Player");
            return null;
        }

        try {
            // [Google Gemini]
            if (provider === 'gemini') {
                const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
                const res = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: prompt }] }],
                        generationConfig: { temperature: 0.7 }
                    })
                });
                const data = await res.json();
                if (data.error) throw new Error(data.error.message);
                return data.candidates[0].content.parts[0].text;
            }

            // [OpenRouter, OpenAI, Custom (OAI 호환)]
            let endpoint = '';
            let headers = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${key}`
            };

            if (provider === 'openrouter') {
                endpoint = 'https://openrouter.ai/api/v1/chat/completions';
                headers['HTTP-Referer'] = window.location.href;
                headers['X-Title'] = 'SillyTavern Music Player';
            } else if (provider === 'openai') {
                endpoint = 'https://api.openai.com/v1/chat/completions';
            } else if (provider === 'custom') {
                endpoint = s.customApiEndpoint;
                if (!endpoint) {
                    toastr.warning("커스텀 엔드포인트 URL을 입력해주세요.", "Music Player");
                    return null;
                }
            }

            const res = await fetch(endpoint, {
                method: 'POST',
                headers: headers,
                body: JSON.stringify({
                    model: model,
                    messages: [{ role: 'user', content: prompt }],
                    temperature: 0.7
                })
            });
            const data = await res.json();
            if (data.error) throw new Error(data.error.message);
            return data.choices[0].message.content;

        } catch (error) {
            console.error("[Music Player] Custom API Error:", error);
            toastr.error(`연결 실패: ${error.message}`, "Music Player API 오류");
            return null;
        }
    }

    function parseJsonSafely(response) {
        // 제공자별 응답 형식 차이(문자열/콘텐츠 배열/객체)를 하나의 텍스트로 정리한다.
        const toText = (value) => {
            if (typeof value === 'string') return value;
            if (Array.isArray(value)) return value.map(toText).filter(Boolean).join('\n');
            if (!value || typeof value !== 'object') return '';
            if (value.text) return toText(value.text);
            if (typeof value.content === 'string') return value.content;
            if (value.content) return toText(value.content);
            if (value.message?.content) return toText(value.message.content);
            if (value.choices?.[0]?.message?.content) return toText(value.choices[0].message.content);
            // 연결 프로필별 래퍼가 달라도 텍스트가 묻히지 않도록 남은 필드를 순회한다.
            return Object.values(value).map(toText).filter(Boolean).join('\n');
        };
        const cleanField = (value) => String(value || '')
            .replace(/^[\s"'“”‘’*`]+|[\s"'“”‘’*`]+$/g, '')
            .trim();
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
            const title = cleanField(value.title ?? value.곡명 ?? value.제목);
            const artist = cleanField(value.artist ?? value.아티스트 ?? value.가수);
            if (title) return { title, artist, reason: cleanField(value.reason ?? value.이유) };
            for (const item of Object.values(value)) {
                const candidate = fromObject(item, seen);
                if (candidate) return candidate;
            }
            return null;
        };
        // 연결 프로필이 JSON 객체·배열을 그대로 반환하는 경우도 바로 읽는다.
        const objectCandidate = fromObject(response);
        if (objectCandidate) return objectCandidate;
        let text = toText(response);
        if (!text && response && typeof response === 'object') {
            try { text = JSON.stringify(response); } catch { /* 순환 객체는 빈 응답으로 처리 */ }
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
                if (title) {
                    return { title, artist, reason: cleanField(parsed?.reason) };
                }
            }
        } catch (error) {
            console.warn(`[${EXTENSION_NAME}] JSON 응답을 해석하지 못해 일반 텍스트 형식으로 재시도합니다.`, error);
        }

        // 깨진 JSON도 title/artist 필드만 보이면 카드를 표시한다.
        const looseTitle = clean.match(/["']?(?:title|곡명|제목)["']?\s*[:：]\s*["']?([^"'\n,}]+)["']?/i)?.[1];
        const looseArtist = clean.match(/["']?(?:artist|아티스트|가수)["']?\s*[:：]\s*["']?([^"'\n,}]+)["']?/i)?.[1];
        if (looseTitle) return { title: cleanField(looseTitle), artist: cleanField(looseArtist), reason: '' };

        // 모델이 JSON 지시를 따르지 않았을 때의 흔한 추천 문장도 허용한다.
        const labelled = clean.match(/(?:추천곡|곡명|제목|title)\s*[:：]\s*(.+?)\s*[-–—]\s*(.+?)(?:\n|$)/i);
        if (labelled) {
            const reason = clean.match(/(?:이유|reason)\s*[:：]\s*(.+?)(?:\n|$)/i)?.[1] || '';
            return { title: cleanField(labelled[1]), artist: cleanField(labelled[2]), reason: cleanField(reason) };
        }

        const direct = clean.match(/^\s*(?:🎵\s*)?(.+?)\s*[-–—]\s*(.+?)(?:\n|$)/m);
        if (direct) return { title: cleanField(direct[1]), artist: cleanField(direct[2]), reason: '' };

        // 마지막 안전장치: 어떤 문장이 와도 첫 줄을 카드 제목으로 사용한다.
        const fallbackTitle = clean.split('\n').map(line => line.trim()).find(Boolean);
        return fallbackTitle ? { title: cleanField(fallbackTitle).slice(0, 100), artist: '', reason: '' } : null;
    }

    async function onMessageReceived(messageIdOrData) {
        const s = getSettings();
        if (!s?.enabled) return;
        if (isProcessing) return;

        const now = Date.now();
        if (now - lastCardTime < s.cooldownMinutes * 60 * 1000) return;

        const context = SillyTavern.getContext();
        const messages = context?.chat;
        if (!messages?.length) return;

        // MESSAGE_RECEIVED가 알려 준 메시지를 우선 사용한다. 마지막 메시지만 보면
        // 스트리밍/그룹 채팅/스와이프 중 사용자 메시지를 잘못 읽어 추천이 누락될 수 있다.
        const eventMessageId = typeof messageIdOrData === 'object' && messageIdOrData !== null
            ? (messageIdOrData.messageId ?? messageIdOrData.message_id ?? messageIdOrData.index)
            : messageIdOrData;
        const messageIndex = Number(eventMessageId);
        const eventMessage = Number.isInteger(messageIndex) ? messages[messageIndex] : null;
        const lastMsg = eventMessage || messages[messages.length - 1];
        if (!lastMsg || lastMsg.is_user) return;

        const text = lastMsg.mes || '';
        const triggered = await checkTrigger(text, s.triggerSensitivity, context);
        if (!triggered) return;

        isProcessing = true;

        try {
            const musicInfo = await requestMusic(text, context);
            if (!musicInfo) return;

            const videoInfo = await searchYouTube(musicInfo, s.youtubeApiKey);
            // 아티스트가 비어 있을 때만 검색 결과의 채널명을 보조값으로 사용한다.
            if (!hasArtistName(musicInfo.artist)) {
                musicInfo.artist = videoInfo.channelTitle || '아티스트 정보 없음';
            }
            renderCard(musicInfo, videoInfo, context, s.cardStyle || 'full');
            // 실제로 카드를 표시한 경우에만 쿨다운을 시작한다.
            lastCardTime = Date.now();
        } catch (err) {
            console.error(`[${EXTENSION_NAME}] 루프 오류:`, err);
        } finally {
            isProcessing = false;
        }
    }

    async function checkTrigger(text, sensitivity, context) {
        const count = TRIGGER_PATTERNS.filter(pattern => text.toLowerCase().includes(pattern.toLowerCase())).length;
        if (sensitivity === 'very-high') return text.trim().length > 0;
        if (sensitivity === 'high') {
            if (count >= 1) return true;
            try {
                const charName = context.name2 || '캐릭터';
                const prompt = `다음은 "${charName}"의 대화 메시지야:\n"${text}"\n감정, 분위기, 장소, 행동, 관계 변화가 느껴져 음악 카드가 어울리면 "yes", 아니면 "no"만 답해.`;
                const res = await getAiResponse(prompt);
                return res?.toLowerCase().includes('yes') ?? false;
            } catch { return false; }
        }
        if (sensitivity === 'very-low') return count >= 3;
        if (sensitivity === 'low') return count >= 2;
        return count >= 1;
    }

    async function requestMusic(text, context) {
        const charName = context.name2 || '캐릭터';
        const recentChat = (context.chat || []).slice(-6).map(m => `${m.is_user ? (context.name1 || 'User') : (context.name2 || '캐릭터')}: ${m.mes}`).join('\n');
        const preferences = [
            getSettings().preferredMusic ? `선호: ${getSettings().preferredMusic}` : '',
            getSettings().avoidMusic ? `피하기: ${getSettings().avoidMusic}` : '',
        ].filter(Boolean).join('\n');
        const recentSongs = getRecentSongs(50);
        const bannedSongs = recentSongs.length
            ? `\n[최근 추천한 곡 — 절대 다시 추천하지 마]\n${recentSongs.map(song => `- ${song.title} — ${song.artist}`).join('\n')}\n`
            : '';
        const prompt = `다음은 나(User)와 "${charName}"와의 최근 대화야.
---
${recentChat}
---
${preferences ? `\n[음악 취향]\n${preferences}\n` : ''}
${bannedSongs}
[중요 지침]
1. 만약 대화 중에 유저나 캐릭터가 특정 곡 제목이나 아티스트를 명시하며 듣자고 했다면, 반드시 그 곡을 찾아줘.
2. 특정 곡 언급이 없다면, 현재 분위기와 감정에 맞는 실제 존재하는 정식 발매곡 1개를 추천해. 존재가 확실하지 않은 곡명·아티스트명은 절대로 만들지 마.
3. [음악 취향]의 '선호'에 적힌 아티스트나 장르를 우선 고려하고, '피하기'에 적힌 장르·분위기·아티스트와 맞는 곡은 절대 추천하지 마.
4. [최근 추천한 곡]에 있는 곡과 같은 곡은 제목 표기가 조금 달라도 절대 추천하지 마. 완전히 새로운 곡을 골라.
5. 표기는 YouTube의 공식 음원 검색에 바로 쓸 수 있게 작성해. 외국 곡의 title과 artist는 반드시 정식 발매본의 원문 표기(원래 언어·문자·철자)로 써. 한글 번역, 한글 음역, 의역, 임의의 한국어 부제는 절대 쓰지 마. 예: "Blinding Lights" / "The Weeknd"처럼 써야 하며 "눈부신 불빛" / "더 위켄드"처럼 쓰면 안 돼.
6. 대화에 외국 곡의 한글 번역명이나 음역명이 언급되어도, JSON의 title·artist에는 해당 곡의 공식 원문 표기로 변환해서 넣어.
반드시 아래 JSON 형식으로만 답해. 마크다운이나 다른 부가 설명은 절대 쓰지 마.
{"title":"곡제목","artist":"아티스트명","reason":"한줄이유15자이내"}`;
        try {
            const res = await getAiResponse(prompt);
            if (!res) {
                console.warn(`[${EXTENSION_NAME}] 음악 추천 API가 빈 응답을 반환했습니다.`);
                toastr.warning('음악 추천 API의 응답이 비어 있습니다. 연결 프로필과 콘솔을 확인해주세요.', 'Music Player');
                return null;
            }
            let music = parseJsonSafely(res);
            if (!music) {
                console.warn(`[${EXTENSION_NAME}] 음악 추천 응답을 JSON으로 해석하지 못했습니다:`, res);
                toastr.warning('음악 추천 응답 형식을 읽지 못했습니다. 콘솔에서 응답을 확인해주세요.', 'Music Player');
                return null;
            }
            music = await completeArtistName(music);
            if (!isDuplicateSong(music)) return music;

            // 모델이 목록을 무시했을 때 한 번 더 교정 요청해 실제 중복 노출을 막는다.
            const retry = await getAiResponse(`${prompt}\n\n방금 추천한 "${music.title} — ${music.artist}"는 최근 목록에 있어 사용할 수 없어. 최근 목록과 겹치지 않는 다른 실제 곡으로 JSON만 다시 답해.`);
            const alternate = retry ? parseJsonSafely(retry) : null;
            if (!alternate) return null;
            const completedAlternate = await completeArtistName(alternate);
            return !isDuplicateSong(completedAlternate) ? completedAlternate : null;
        } catch (err) {
            console.error(`[${EXTENSION_NAME}] 음악 추천 요청 실패:`, err);
            const errorMessage = err?.message || String(err);
            toastr.error(`음악 추천 응답 처리 중 오류가 발생했습니다: ${errorMessage}`, 'Music Player', { timeOut: 12000 });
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
        } catch { /* 아래의 느슨한 추출을 계속 시도한다. */ }
        return text.match(/["']?(?:artist|아티스트|가수)["']?\s*[:：]\s*["']?([^"'\n,}]+)["']?/i)?.[1]?.trim() || '';
    }

    async function completeArtistName(music) {
        if (!music || hasArtistName(music.artist)) return music;
        try {
            const response = await getAiResponse(`곡 제목 "${music.title}"의 실제 아티스트명만 찾아줘. 외국 아티스트면 한글 번역·음역이 아닌 공식 원문 철자로 써. 반드시 JSON 한 줄로만 답해. {"artist":"아티스트명"}`);
            const artist = extractArtistName(response);
            if (artist) music.artist = artist;
        } catch (error) {
            console.warn(`[${EXTENSION_NAME}] 아티스트명 보정 실패:`, error);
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
        if (!musicInfo?.title || isDuplicateSong(musicInfo)) return;
        const settings = getSettings();
        const history = Array.isArray(settings.songHistory) ? settings.songHistory : [];
        history.push({
            title: String(musicInfo.title), artist: String(musicInfo.artist || ''),
            watchUrl: videoInfo?.watchUrl || '', playedAt: Date.now(),
        });
        settings.songHistory = history.slice(-50);
        saveSettingsDebounced();
    }

    async function searchYouTube(musicInfo, apiKey) {
        const q = encodeURIComponent(`${musicInfo.title} ${musicInfo.artist}`);
        const fallback = { videoId: null, watchUrl: `https://www.youtube.com/results?search_query=${q}`, thumbnail: null, channelTitle: '' };
        if (!apiKey) return fallback;
        try {
            const res = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&q=${q}+official&type=video&maxResults=1&key=${apiKey}`);
            const data = await res.json();
            if (!data.items?.length) return fallback;
            const item = data.items[0];
            return { videoId: item.id.videoId, watchUrl: `https://www.youtube.com/watch?v=${item.id.videoId}`, thumbnail: item.snippet.thumbnails?.medium?.url || null, channelTitle: item.snippet.channelTitle || '' };
        } catch { return fallback; }
    }

    function renderCard(musicInfo, videoInfo, context, style, recordHistory = true) {
        const charName = context.name2 || '캐릭터';
        const cardId   = `cmp-card-${Date.now()}`;
        const watchUrl = videoInfo?.watchUrl || '#';
        const thumb    = videoInfo?.thumbnail;

        const historyBtn = `<button class="music-card-history" title="최근 들은 곡" aria-label="최근 들은 곡"><i class="fa-solid fa-clock-rotate-left"></i></button>`;
        const minBtn   = `<button class="music-card-minimize" title="최소화">−</button>`;
        const closeBtn = `<button class="music-card-close" data-id="${cardId}" title="닫기">✕</button>`;
        const playBtn  = `<button class="music-card-play" data-url="${escapeHtml(watchUrl)}" title="YouTube에서 열기">▶</button>`;
        const controls = `<div class="music-card-controls">${historyBtn}${playBtn}${minBtn}${closeBtn}</div>`;
        let card = '';

        if (style === 'cassette') {
            card = `<div class="music-card-wrapper" id="${cardId}"><div class="music-card-cassette"><div class="cassette-reel cassette-reel-left"></div><div class="cassette-info"><div class="cassette-label">MIXTAPE</div><div class="cassette-title">${escapeHtml(musicInfo.title)}</div><div class="cassette-artist">${escapeHtml(musicInfo.artist)}</div></div><div class="cassette-reel cassette-reel-right"></div>${controls}</div></div>`;
        } else if (style === 'minimal') {
            const thumbHtml = thumb ? `<img class="minimal-cover" src="${escapeHtml(thumb)}" />` : `<div class="minimal-cover minimal-cover-placeholder"><i class="fa-solid fa-music"></i></div>`;
            card = `<div class="music-card-wrapper" id="${cardId}"><div class="music-card-minimal">${thumbHtml}<div class="minimal-info"><div class="minimal-title">${escapeHtml(musicInfo.title)}</div><div class="minimal-artist">${escapeHtml(musicInfo.artist)}</div></div>${controls}</div></div>`;
        } else if (style === 'neon') {
            const thumbHtml = thumb ? `<img class="aurora-cover" src="${escapeHtml(thumb)}" />` : `<div class="aurora-cover aurora-cover-placeholder"><i class="fa-solid fa-music"></i></div>`;
            card = `<div class="music-card-wrapper" id="${cardId}"><div class="music-card-aurora"><div class="aurora-art">${thumbHtml}</div><div class="aurora-info"><div class="aurora-label"><span></span> NOW PLAYING</div><div class="aurora-title">${escapeHtml(musicInfo.title)}</div><div class="aurora-artist">${escapeHtml(musicInfo.artist)}</div></div>${controls}</div></div>`;
        } else if (style === 'deck') {
            const thumbHtml = thumb ? `<img class="studio-cover" src="${escapeHtml(thumb)}" />` : `<div class="studio-cover studio-cover-placeholder"><i class="fa-solid fa-compact-disc"></i></div>`;
            card = `<div class="music-card-wrapper" id="${cardId}"><div class="music-card-studio"><div class="studio-art">${thumbHtml}<div class="studio-vinyl"></div></div><div class="studio-info"><div class="studio-label">SELECTED TRACK</div><div class="studio-title">${escapeHtml(musicInfo.title)}</div><div class="studio-artist">${escapeHtml(musicInfo.artist)}</div></div>${controls}</div></div>`;
        } else if (style === 'retro') {
            card = `<div class="music-card-wrapper" id="${cardId}"><div class="music-card-ipod"><div class="ipod-icon">🎵</div><div class="ipod-screen"><marquee scrollamount="3" scrolldelay="0" class="ipod-marquee"><b>${escapeHtml(musicInfo.title)}</b> — ${escapeHtml(musicInfo.artist)}</marquee></div>${controls}</div></div>`;
        } else if (style === 'text') {
            card = `<div class="music-card-wrapper" id="${cardId}"><div class="music-card-airpods"><div class="airpods-icon">🎧</div><div class="airpods-screen"><marquee scrollamount="3" scrolldelay="0" class="airpods-marquee"><b>${escapeHtml(musicInfo.title)}</b> — ${escapeHtml(musicInfo.artist)}</marquee></div>${controls}</div></div>`;
        } else if (style === 'mini') {
            const thumbHtml = thumb ? `<img class="lp-cover" src="${escapeHtml(thumb)}" />` : `<div class="lp-cover placeholder">🎵</div>`;
            card = `<div class="music-card-wrapper" id="${cardId}"><div class="music-card-lp"><div class="lp-container">${thumbHtml}<div class="lp-hole"></div></div><div class="lp-info"><div class="lp-title">${escapeHtml(musicInfo.title)}</div><div class="lp-artist">${escapeHtml(musicInfo.artist)}</div></div>${controls}</div></div>`;
        } else {
            const thumbHtml = thumb ? `<img class="music-card-thumbnail" src="${escapeHtml(thumb)}" />` : `<div class="music-card-thumbnail-placeholder">🎵</div>`;
            card = `<div class="music-card-wrapper" id="${cardId}"><div class="music-card">${thumbHtml}<div class="music-card-info"><div class="music-card-label">${escapeHtml(charName)} 듣는 중</div><div class="music-card-title">${escapeHtml(musicInfo.title)}</div><div class="music-card-artist">${escapeHtml(musicInfo.artist)}</div></div>${controls}</div></div>`;
        }

        if ($('#cmp-floating-container').length === 0) {
            $(document.body).append('<div id="cmp-floating-container" style="display:none;"></div>');
        }
        $('#cmp-minimized-btn').hide();
        // 드래그·저장 위치·페이드 애니메이션을 모두 거치지 않고 즉시 중앙에 표시한다.
        $('#cmp-floating-container')
            .stop(true, true)
            .html(card)
            .css({ display: 'flex', visibility: 'visible', opacity: 1, left: '50%', top: '65px', right: 'auto', bottom: 'auto', transform: 'translateX(-50%)' })
            .show();
        if (recordHistory) rememberSong(musicInfo, videoInfo);
    }

    function renderHistoryPopover() {
        const songs = getRecentSongs(10);
        const list = songs.length ? songs.map(song => `<a class="cmp-history-item" href="${escapeHtml(song.watchUrl || '#')}" target="_blank"><span class="cmp-history-num">${songs.indexOf(song) + 1}</span><span><b>${escapeHtml(song.title)}</b><small>${escapeHtml(song.artist)}</small></span></a>`).join('') : '<div class="cmp-history-empty">아직 추천된 곡이 없어요.</div>';
        $('.cmp-history-popover').remove();
        $('#cmp-floating-container').append(`<div class="cmp-history-popover"><div class="cmp-history-heading">최근 들은 곡 <span>최근 10곡</span></div>${list}</div>`);
        const $popover = $('.cmp-history-popover');
        if ($popover[0].getBoundingClientRect().bottom > window.innerHeight - 8) {
            $popover.addClass('cmp-history-popover-up');
        }
    }

    function getWidgetViewport(element) {
        // SillyTavern의 UI 배율은 fixed 요소의 CSS 좌표와 포인터 좌표를 다르게 만든다.
        // 실제 렌더 폭/원래 CSS 폭의 비율을 써서 둘을 같은 좌표계로 맞춘다.
        const rect = element?.getBoundingClientRect?.();
        const rawWidth = element?.offsetWidth || rect?.width || 1;
        const rawHeight = element?.offsetHeight || rect?.height || 1;
        const scaleX = rect?.width ? rect.width / rawWidth : 1;
        const scaleY = rect?.height ? rect.height / rawHeight : 1;
        return {
            width: window.innerWidth / scaleX,
            height: window.innerHeight / scaleY,
            scaleX,
            scaleY,
        };
    }

    function restoreWidgetPosition() {
        const position = getSettings().widgetPosition;
        if (!position) return;
        // 이전 버전은 기기별 픽셀 좌표를 저장했다. 다른 화면에서는 왼쪽 모서리로
        // 밀릴 수 있으므로 한 번만 초기 중앙 위치로 되돌리고 새 방식으로 다시 저장한다.
        if (position.version !== 4 || !Number.isFinite(position.x) || !Number.isFinite(position.y)) {
            getSettings().widgetPosition = null;
            saveSettingsDebounced();
            resetWidgetPosition();
            return;
        }
        const $container = $('#cmp-floating-container');
        const rect = $container[0].getBoundingClientRect();
        const marginX = 10 / window.innerWidth;
        const marginY = 10 / window.innerHeight;
        const maxX = Math.max(marginX, 1 - rect.width / window.innerWidth - marginX);
        const maxY = Math.max(marginY, 1 - rect.height / window.innerHeight - marginY);
        const x = Math.max(marginX, Math.min(maxX, position.x));
        const y = Math.max(marginY, Math.min(maxY, position.y));
        $container.css({ left: `${x * 100}%`, top: `${y * 100}%`, right: 'auto', bottom: 'auto', transform: 'none' });
    }

    function resetWidgetPosition() {
        $('#cmp-floating-container').css({ left: '50%', top: '65px', right: 'auto', bottom: 'auto', transform: 'translateX(-50%)' });
    }

    function escapeHtml(str) {
        if (!str) return '';
        return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    $(document).on('click', '.music-card-close', function () {
        const cardId = $(this).attr('data-id');
        $(`#${cardId}`).fadeOut(200, function () { $(this).remove(); });
        $('#cmp-minimized-btn').hide();
        $('#cmp-floating-container').hide();
    });

    $(document).on('click', '.music-card-minimize', function () {
        $('#cmp-floating-container').fadeOut(200, function () {
            $('#cmp-minimized-btn').fadeIn(200);
        });
    });

    $(document).on('click', '.music-card-play', function () {
        const url = $(this).attr('data-url');
        if (url) window.open(url, '_blank');
    });

    $(document).on('click', '.music-card-history', function (event) {
        event.stopPropagation();
        const popover = $('.cmp-history-popover');
        if (popover.length) popover.remove(); else renderHistoryPopover();
    });

    $(document).on('pointerdown', '.music-card-drag', function (event) {
        const pointerEvent = event.originalEvent || event;
        event.preventDefault();
        event.stopPropagation();
        const $container = $('#cmp-floating-container');
        const handle = event.currentTarget;
        const container = $container[0];
        const startRect = container.getBoundingClientRect();
        const startX = pointerEvent.clientX;
        const startY = pointerEvent.clientY;
        const grabX = Math.max(0, Math.min(1, (startX - startRect.left) / startRect.width));
        const grabY = Math.max(0, Math.min(1, (startY - startRect.top) / startRect.height));
        let hasMoved = false;
        handle.setPointerCapture?.(pointerEvent.pointerId);
        const move = (moveEvent) => {
            moveEvent.preventDefault();
            const deltaX = moveEvent.clientX - startX;
            const deltaY = moveEvent.clientY - startY;
            // 클릭만 했을 때는 위치 관련 CSS를 전혀 건드리지 않는다.
            if (!hasMoved && Math.hypot(deltaX, deltaY) < 4) return;
            hasMoved = true;
            $(handle).addClass('is-dragging');
            const marginX = 10 / window.innerWidth;
            const marginY = 10 / window.innerHeight;
            const widthRatio = startRect.width / window.innerWidth;
            const heightRatio = startRect.height / window.innerHeight;
            const x = Math.max(marginX, Math.min(1 - widthRatio - marginX, moveEvent.clientX / window.innerWidth - grabX * widthRatio));
            const y = Math.max(marginY, Math.min(1 - heightRatio - marginY, moveEvent.clientY / window.innerHeight - grabY * heightRatio));
            $container.css({ left: `${x * 100}%`, top: `${y * 100}%`, right: 'auto', bottom: 'auto', transform: 'none' });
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


    $(document).on('click', '#cmp-minimized-btn', function () {
        $(this).fadeOut(200, function () {
            $('#cmp-floating-container').css('display', 'flex').hide().fadeIn(200);
        });
    });

    initExtension();
})();
