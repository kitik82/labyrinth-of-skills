import type { DialogueNode, NpcEntity } from '../core/types/index.ts';

export const DIALOGUES: Record<NpcEntity['id'], Record<string, DialogueNode>> = {
  broken_man: {
    start: {
      id: 'start',
      speaker: 'Сломанный человек',
      text: '…Уже здесь? Думал, пройдёт хотя бы месяц, прежде чем кто-то решится войти. Меня зови Сломанным человеком — тем, кто провалил испытание. Нужны объяснения или сразу пойдёшь вниз?',
      choices: [
        {
          id: 'calm_ask',
          text: 'Спокойно выслушать правила Лабиринта.',
          nextNodeId: 'explain',
          action: 'gatekeeper_calm',
        },
        {
          id: 'rude_ask',
          text: 'Требовать лучшее снаряжение и ответы немедленно!',
          nextNodeId: 'rude',
          action: 'gatekeeper_rude',
        },
        {
          id: 'enter_now',
          text: 'У меня нет вопросов. Просто дай снаряжение.',
          nextNodeId: 'gear',
          action: 'gatekeeper_neutral',
        },
      ],
    },
    explain: {
      id: 'explain',
      speaker: 'Сломанный человек',
      text: 'В этом Лабиринте сто этажей. Чем глубже — тем беспощаднее. Внутри есть гном, он торгует вещами… если сочтёт тебя достойным. Еда и восстановление — твоя забота. А теперь держи стартовое снаряжение.',
      choices: [
        {
          id: 'take_gear_calm',
          text: 'Благодарю. Я запомню.',
          action: 'gatekeeper_give_gear_calm',
          close: true,
        },
      ],
    },
    rude: {
      id: 'rude',
      speaker: 'Сломанный человек',
      text: 'Нахал… (Его глаза вспыхивают холодной яростью. Воздух вокруг тяжелеет так, что сжимается грудь — он в упор прожигает тебя взглядом, медленно сжимая кулаки.) Ты вообще понимаешь, на кого сейчас повысил голос?!',
      choices: [
        {
          id: 'rude_silent',
          text: 'Отвести взгляд и промолчать.',
          nextNodeId: 'rude_forgiven',
        },
        {
          id: 'rude_apologize',
          text: 'Извиниться за дерзость.',
          nextNodeId: 'rude_apologized',
        },
        {
          id: 'rude_snap_back',
          text: 'Огрызнуться: «Не пугай меня! Я сказал — отдай снаряжение!»',
          nextNodeId: 'rude_beaten',
          action: 'gatekeeper_beat_player',
        },
      ],
    },
    rude_forgiven: {
      id: 'rude_forgiven',
      speaker: 'Сломанный человек',
      text: '…Хм. Хоть инстинкт самосохранения у тебя работает. На первый раз прощаю. Забирай базовое снаряжение — и больше не испытывай моё терпение.',
      choices: [
        {
          id: 'take_gear_rude_silent',
          text: '…Забрать снаряжение и отойти.',
          action: 'gatekeeper_give_gear_rude',
          close: true,
        },
      ],
    },
    rude_apologized: {
      id: 'rude_apologized',
      speaker: 'Сломанный человек',
      text: '(Давление медленно спадает. Он тяжело выдыхает и качает головой.) Ладно… на первый раз прощаю. В этом месте гордыня убивает быстрее монстров. Держи базовое снаряжение и иди внутрь.',
      choices: [
        {
          id: 'take_gear_rude_apologize',
          text: 'Спасибо. Больше не повторится.',
          action: 'gatekeeper_give_gear_rude',
          close: true,
        },
      ],
    },
    rude_beaten: {
      id: 'rude_beaten',
      speaker: 'Сломанный человек',
      text: '(Ты не успеваешь даже моргнуть — чудовищный удар в корпус выбивает весь воздух, а следом тебя швыряет на брусчатку. Перед глазами плывёт, всё тело ломит от боли.) Считай, что я проявил милосердие и оставил тебя в живых. Никакого снаряжения ты от меня не получишь. Ползи в пещеру с голыми руками — или сдохни здесь.',
      choices: [
        {
          id: 'beaten_leave',
          text: '…Кое-как подняться и отойти.',
          close: true,
        },
      ],
    },
    after_beaten: {
      id: 'after_beaten',
      speaker: 'Сломанный человек',
      text: '(Он холодно смотрит на тебя сверху вниз.) Я уже сказал — от меня ты ничего не получишь. Проваливай в пещеру, пока я не передумал оставлять тебя в живых.',
      choices: [{ id: 'leave', text: 'Молча отойти.', close: true }],
    },
    gear: {
      id: 'gear',
      speaker: 'Сломанный человек',
      text: 'Короткий разговор мне по душе. Ржавый меч и поношенная тканевая броня — всё, что положено новичку. Выживешь или сгинешь — зависит только от тебя.',
      choices: [
        {
          id: 'take_gear_plain',
          text: 'Принято.',
          action: 'gatekeeper_give_gear_plain',
          close: true,
        },
      ],
    },
    already_given: {
      id: 'already_given',
      speaker: 'Сломанный человек',
      text: 'Проход в пещеру прямо за моей спиной. Я не могу вмешаться в твой путь. Не торопись умирать.',
      choices: [{ id: 'leave', text: 'Отойти.', close: true }],
    },
  },

  lost_king_dwarf: {
    start_trial: {
      id: 'start_trial',
      speaker: 'Потерянный король',
      text: 'Хм, уже добрался? Я — здешний торговец. Но я не собираюсь показывать свои товары зелёному новичку, который сбежит от первой же крысы. Выйди в коридоры и вернись живым — тогда поговорим.',
      choices: [
        {
          id: 'already_killed_rat',
          text: 'Я уже убил крысу. (Показать добычу)',
          action: 'dwarf_claim_already_killed',
          requiresFlag: 'hasRatKill',
        },
        { id: 'ok_trial', text: 'Хорошо. Я вернусь.', action: 'dwarf_accept_trial', close: true },
        { id: 'why_refuse', text: 'Почему ты ничего не продаёшь?', nextNodeId: 'why' },
      ],
    },
    why: {
      id: 'why',
      speaker: 'Потерянный король',
      text: 'Потому что мертвецу всё равно не нужны щиты и луки! Покажи, из какого теста ты сделан. Пройди дальше и возвращайся.',
      choices: [
        {
          id: 'already_killed_rat',
          text: 'Я уже убил крысу. (Показать добычу)',
          action: 'dwarf_claim_already_killed',
          requiresFlag: 'hasRatKill',
        },
        { id: 'go', text: 'Понял.', action: 'dwarf_accept_trial', close: true },
      ],
    },
    return_killed_hq: {
      id: 'return_killed_hq',
      speaker: 'Потерянный король',
      text: '(Трубка падает изо рта гнома!) Постой… ты не просто вернулся — ты ПРИКОНЧИЛ Большую крысу?! И какого качества трофеи! Даже мои солдаты с ними мучились… Ладно, слушай: держи Тяжёлый башенный щит бесплатно — это инвестиция. А на карте я отметил Источник жизни.',
      choices: [
        {
          id: 'accept_gift',
          text: 'Принять щит и открыть торговлю.',
          action: 'dwarf_gift_and_shop',
          close: true,
        },
      ],
    },
    return_killed_lq: {
      id: 'return_killed_lq',
      speaker: 'Потерянный король',
      text: 'Хм… ты всё-таки убил крысу, хоть и изрядно испортил шкуру. Что ж, слово есть слово — открываю лавку и отмечу на карте Источник жизни.',
      choices: [
        { id: 'open_shop_lq', text: 'Посмотреть товары.', action: 'dwarf_unlock_normal_shop', close: true },
      ],
    },
    return_fled: {
      id: 'return_fled',
      speaker: 'Потерянный король',
      text: 'Ха. Сбежал, поджав хвост? Ну, ты выжил — формально условие выполнено. Лавку открою, но цены для трусов выше. Ищи Источник жизни на севере, если хватит духу добежать.',
      choices: [
        { id: 'open_shop_fled', text: 'Посмотреть товары.', action: 'dwarf_unlock_fled_shop', close: true },
      ],
    },
    shop_ready: {
      id: 'shop_ready',
      speaker: 'Потерянный король',
      text: 'Ну что, есть что продать или прикупить? В лавке есть всё, что положено искателю твоей глубины — и за честную добычу я плачу без обмана.',
      choices: [
        { id: 'open_shop', text: 'Открыть лавку.', action: 'open_shop', close: true },
        { id: 'ask_spring', text: 'Напомни про Источник жизни.', nextNodeId: 'spring_info' },
        { id: 'ask_boss', text: 'Что ждёт впереди?', nextNodeId: 'boss_info' },
        { id: 'leave', text: 'Уйти.', close: true },
      ],
    },
    spring_info: {
      id: 'spring_info',
      speaker: 'Потерянный король',
      text: 'Далеко на севере, за Длинным коридором. Вода Источника мгновенно лечит тело, снимает яды и лихорадку. Но разум она не чинит — от ментальной усталости нужен настоящий отдых.',
      choices: [{ id: 'back', text: 'Назад.', nextNodeId: 'shop_ready' }],
    },
    boss_info: {
      id: 'boss_info',
      speaker: 'Потерянный король',
      text: 'За багровой дверью на северо-востоке сидит Гигантская крыса. Её когти рвут деревянные щиты в щепки. Можешь запастись парализующими стрелами… или маслом с бомбами, если плевать на шкуру.',
      choices: [{ id: 'back', text: 'Назад.', nextNodeId: 'shop_ready' }],
    },
    floor2_transition: {
      id: 'floor2_transition',
      speaker: 'Потерянный король',
      text: 'Значит, ты действительно завалил Гигантскую крысу! Хорошо выглядишь. Мясо продай сразу в лавке — в инвентаре оно испортится, и тогда даже сопротивление болезням не спасёт. Шкуры и когти береги для кузнеца на глубине! А ниже я разверну полную лавку с новыми припасами и снаряжением.',
      choices: [
        { id: 'open_shop', text: 'Открыть лавку.', action: 'open_shop', close: true },
        { id: 'ask_spring', text: 'Напомни про Источник жизни.', nextNodeId: 'spring_info' },
        { id: 'ask_boss', text: 'Что ждёт впереди?', nextNodeId: 'boss_info' },
        { id: 'descend_floor2', text: 'Спуститься ниже (Итоги 1-го этажа).', action: 'finish_floor1', close: true },
        { id: 'leave', text: 'Уйти.', close: true },
      ],
    },
  },

  ainshar: {
    start: {
      id: 'start',
      speaker: 'Айнцхар',
      text: 'Хорошие рефлексы. Ты искатель приключений, так? Я — святой рыцарь Айнцхар, Искатель Божественного. Прежде чем тратить слова и доверять кому-то наследие ордена, я должен знать, что у тебя внутри. Отвечай честно: зачем ты спустился в Лабиринт?',
      choices: [
        {
          id: 'answer_calm',
          text: '«Чтобы выжить, стать сильнее и понять, на что я способен.»',
          nextNodeId: 'philosophy_q1',
        },
        {
          id: 'answer_arrogant',
          text: '«Этот Лабиринт — лёгкая прогулка. Я здесь, чтобы всех растоптать.»',
          nextNodeId: 'rejected_arrogant',
        },
        {
          id: 'answer_greedy',
          text: '«За золотом и реликвиями. Выкладывай, чему можешь научить.»',
          nextNodeId: 'rejected_greedy',
        },
        {
          id: 'answer_timid',
          text: '«Я… сам не знаю. Просто стараюсь не попасться монстрам на глаза.»',
          nextNodeId: 'rejected_timid',
        },
      ],
    },
    rejected_arrogant: {
      id: 'rejected_arrogant',
      speaker: 'Айнцхар',
      text: 'Спесь ослепляет быстрее клинка в темноте. Такие, как ты, погибают громко и бессмысленно. Мне нечего дать тому, кто считает себя выше самого пути. (Айнцхар холодно отворачивается и растворяется во мраке коридоров.)',
      choices: [{ id: 'leave', text: '…', action: 'ainshar_reject', close: true }],
    },
    rejected_greedy: {
      id: 'rejected_greedy',
      speaker: 'Айнцхар',
      text: 'Наследие ордена — не товар на прилавке и не монета в чужом кошельке. Торгуйся с гномом, искатель, а меня оставь в покое. (Его взгляд становится ледяным, и он уходит в глубину зала.)',
      choices: [{ id: 'leave', text: '…', action: 'ainshar_reject', close: true }],
    },
    rejected_timid: {
      id: 'rejected_timid',
      speaker: 'Айнцхар',
      text: 'Если в тебе нет цели, Лабиринт быстро найдёт её за тебя — и эта цель будет твоей могилой. Ступай. Наследие рыцарей не для дрожащих рук. (Айнцхар молча исчезает в тени.)',
      choices: [{ id: 'leave', text: '…', action: 'ainshar_reject', close: true }],
    },
    philosophy_q1: {
      id: 'philosophy_q1',
      speaker: 'Айнцхар',
      text: 'Ответ честный. Тогда второй вопрос, искатель: что есть истинное оружие?',
      choices: [
        {
          id: 'weapon_will',
          text: '«Продолжение тела и воли.»',
          nextNodeId: 'philosophy_q2',
        },
        {
          id: 'weapon_steel',
          text: '«Хорошая сталь и дорогая броня.»',
          nextNodeId: 'rejected_shallow',
        },
        {
          id: 'weapon_poison',
          text: '«Хитрость, яд и удар в спину.»',
          nextNodeId: 'rejected_dishonor',
        },
      ],
    },
    rejected_shallow: {
      id: 'rejected_shallow',
      speaker: 'Айнцхар',
      text: 'Сталь тупится и ломается, а доспех трещит под первым же по-настоящему страшным ударом. Тот, кто верит лишь в металл, никогда не поймёт Айрак. (Он качает головой и покидает коридор.)',
      choices: [{ id: 'leave', text: '…', action: 'ainshar_reject', close: true }],
    },
    rejected_dishonor: {
      id: 'rejected_dishonor',
      speaker: 'Айнцхар',
      text: 'Это путь убийцы в подворотне, а не воина. Если я передам технику ордена такому человеку, то опозорю память павших. Прощай. (Айнцхар без единого лишнего слова уходит прочь.)',
      choices: [{ id: 'leave', text: '…', action: 'ainshar_reject', close: true }],
    },
    philosophy_q2: {
      id: 'philosophy_q2',
      speaker: 'Айнцхар',
      text: '(В глазах рыцаря на миг вспыхивает одобрение.) Хорошо сказано. Остался последний вопрос: встретишь ли удар, который невозможно пережить?',
      choices: [
        {
          id: 'stand_firm',
          text: '«Встречу, не отводя взгляда.»',
          action: 'ainshar_begin_trial',
          close: true,
        },
        {
          id: 'retreat',
          text: '«Отступлю ради выживания.»',
          nextNodeId: 'trial_failed',
        },
        {
          id: 'challenge_master',
          text: '«Сначала докажи, что сам достоин судить.»',
          action: 'ainshar_mental_challenge',
          close: true,
        },
      ],
    },
    trial_passed: {
      id: 'trial_passed',
      speaker: 'Айнцхар',
      text: 'ХА-ХА-ХА! Я думал, будет сто тысяч, а ты урезал удар до жалких тридцати пяти тысяч и ВЫСТОЯЛ! Изумительно! Я приношу извинения как святой рыцарь — в знак искупления я передам тебе созданную нашим орденом [Технику оружия Айрак] и [Потускневшее кольцо].',
      choices: [
        {
          id: 'learn_iyrak',
          text: 'Принять Технику оружия Айрак и кольцо!',
          action: 'ainshar_grant_iyrak',
          nextNodeId: 'post_iyrak',
        },
      ],
    },
    trial_failed: {
      id: 'trial_failed',
      speaker: 'Айнцхар',
      text: 'Тц… слишком слабый трус. Даже не сумел шевельнуться. Мне не о чем с тобой говорить. (Айнцхар с презрением отворачивается и исчезает в глубине коридоров.)',
      choices: [{ id: 'leave', text: '…', action: 'ainshar_depart', close: true }],
    },
    post_iyrak: {
      id: 'post_iyrak',
      speaker: 'Айнцхар',
      text: 'Теперь всё твоё тело — оружие! А чтобы проверить технику в деле, как насчёт настоящего спарринга из 3 фаз? Не бойся, я буду сдерживаться. И ещё: если услышишь хоть слово о моей пропавшей богине Левиненоф — прошу, скажи мне!',
      choices: [
        {
          id: 'start_spar',
          text: 'Принять 3-фазный спарринг (награда: [Длительный бой]).',
          action: 'ainshar_start_spar',
          requiresNotFlag: 'sparDone',
          close: true,
        },
        {
          id: 'tell_levinenof',
          text: '«Я нашёл зацепку о Левиненоф: 78-й этаж, Библиотека Всего, 24-я секретная комната».',
          action: 'ainshar_tell_levinenof',
          requiresFlag: 'levinenofClueKnown',
          requiresNotFlag: 'toldLevinenof',
          nextNodeId: 'levinenof_reaction',
        },
        { id: 'ask_goddess', text: 'Кто такая Левиненоф?', nextNodeId: 'about_goddess' },
        { id: 'leave', text: 'Отойти.', close: true },
      ],
    },
    about_goddess: {
      id: 'about_goddess',
      speaker: 'Айнцхар',
      text: 'Прекрасная богиня, соединявшая влюблённых. Мой мир погиб, и я — единственный, кто всё ещё помнит её имя. Я брожу по Лабиринту в надежде найти хоть след…',
      choices: [{ id: 'back', text: 'Назад.', nextNodeId: 'post_iyrak' }],
    },
    levinenof_reaction: {
      id: 'levinenof_reaction',
      speaker: 'Айнцхар',
      text: 'Что?.. Библиотека Всего на 78-м этаже?! Как ты… Впрочем, неважно! Это действительно то место, где я ещё не искал! Ты мой величайший благодетель! Прими это [Тусклое кольцо] (+20 HP) и пообещай, что никогда не обучишь технике Айрак подлеца. Мне пора готовиться к спуску!',
      choices: [
        {
          id: 'farewell',
          text: 'Обещаю. Удачного пути, Айнцхар.',
          action: 'ainshar_depart_happy',
          close: true,
        },
      ],
    },
  },

  ancient_stele: {
    start: {
      id: 'start',
      speaker: 'Древняя стела',
      text: 'На замшелом камне выбиты строгие строки: «Вода Источника исцеляет плоть, но не душу. Отдыхай, когда разум тяжелеет. Ищи пустой тупик на востоке, если желаешь прикоснуться к пламени. А за багровой дверью берегись ярости, что не знает оков».',
      choices: [{ id: 'leave', text: 'Отойти.', close: true }],
    },
  },

  captive_blacksmith: {
    start: {
      id: 'start',
      speaker: 'Пленный кузнец',
      text: 'Хвала железу… Наконец-то не гоблин! Эти твари держат меня в самом сердце логова. Прикончи охрану поблизости и отопри железную клетку [E] — тогда я вырвусь к наковальне у входа и выкую тебе добротное снаряжение из трофеев.',
      choices: [{ id: 'leave', text: 'Скоро освобожу.', close: true }],
    },
    rescued: {
      id: 'rescued',
      speaker: 'Пленный кузнец',
      text: 'Ха! Свобода и жар горна — лучшая награда! Благодарю, что вытащил меня из клетки. Наковальня снова поёт: приноси шкуры, когти, руду и прочие трофеи, а я выкую тебе снаряжение покрепче.',
      choices: [
        {
          id: 'open_forge',
          text: 'Открыть наковальню и выковать снаряжение.',
          action: 'open_blacksmith_craft',
          close: true,
        },
        { id: 'leave', text: 'Загляну позже.', close: true },
      ],
    },
  },

  lakiratas_altar: {
    start: {
      id: 'start',
      speaker: 'Алтарь Лакиратаса',
      text: 'Багровая трещина пульсирует, словно сердце павшего бога борьбы. Древний голос звучит прямо в крови: «Выбирай свой жребий, смертный. Обычный путь — либо Пробуждённая кара, где мой Слуга вдвое крепче, быстрее и яростнее, а наградой станет подлинная реликвия клинка. Помни: бегство из святилища навсегда запечатает алтарь и вытянет 99% жизни (останется 1 HP).»',
      choices: [
        {
          id: 'trial_normal',
          text: 'Принять обычное испытание (Слуга Лакиратаса)',
          action: 'lakiratas_trial_normal',
          close: true,
        },
        {
          id: 'trial_awakened',
          text: 'Принять Пробуждённое испытание (×2 ко всем статам — награда: Реликвия)',
          action: 'lakiratas_trial_awakened',
          close: true,
        },
        { id: 'leave', text: 'Отступить и обдумать.', close: true },
      ],
    },
  },
};
