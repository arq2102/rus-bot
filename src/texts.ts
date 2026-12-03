// Все надписи бота на четырёх языках. Русский — образец: если в другом языке
// пропустить строку, проверка типов (npm run check) покажет ошибку.

export type Lang = "ru" | "kk" | "en" | "zh";

// Названия на кнопках выбора языка: каждое — на своём языке.
export const LANGUAGE_NAMES: Record<Lang, string> = {
	ru: "Русский",
	kk: "Қазақша",
	en: "English",
	zh: "中文",
};

// Города с готовых кнопок. Координаты заданы здесь, потому что поиск погоды
// плохо находит переведённые названия (например, «阿斯塔纳» не находит совсем).
export const CITIES: { latitude: number; longitude: number; names: Record<Lang, string> }[] = [
	{
		latitude: 51.18,
		longitude: 71.45,
		names: { ru: "Астана", kk: "Астана", en: "Astana", zh: "阿斯塔纳" },
	},
	{
		latitude: 43.25,
		longitude: 76.95,
		names: { ru: "Алматы", kk: "Алматы", en: "Almaty", zh: "阿拉木图" },
	},
	{
		latitude: 42.32,
		longitude: 69.59,
		names: { ru: "Шымкент", kk: "Шымкент", en: "Shymkent", zh: "奇姆肯特" },
	},
	{
		latitude: 49.8,
		longitude: 73.1,
		names: { ru: "Караганда", kk: "Қарағанды", en: "Karaganda", zh: "卡拉干达" },
	},
];

const ru = {
	// Надписи кнопок: ключ — команда, которую кнопка выполняет.
	buttons: {
		"/all": "🛒 Всё сразу",
		"/settled": "📋 Отчёт",
		"/race": "🏁 Гонка",
		"/any": "🥇 Первый успешный",
		"/chain": "🔗 Цепочка",
		"/iss": "🛰 Где МКС",
		"/ask": "🙋 Спросить имя",
		"/weather": "🌤 Погода в городе",
		"/profile": "👤 Профиль",
		"/language": "🌐 Язык",
		"/city": "🏙 Город",
		"/country": "🌍 Страна",
		"/age": "🎂 Возраст",
		"/address": "🏠 Адрес",
		"/family": "💍 Семейное положение",
		"/job": "💼 Профессия",
		"/currency": "💱 Валюта",
		"/forget_ask": "🗑 Удалить всё",
		"/menu": "⬅️ Назад",
		"/cancel": "❌ Отмена",
		"/forget": "✅ Да, удалить",
	},
	// Вопросы бота перед готовыми вариантами.
	questions: {
		"/city": "Выберите город или напишите свой",
		"/country": "Выберите страну или напишите свою",
		"/age": "Выберите возраст или напишите свой",
		"/address": "Выберите район или напишите свой",
		"/family": "Выберите семейное положение или напишите своё",
		"/job": "Выберите профессию или напишите свою",
		"/currency": "Выберите валюту",
		"/language": "Выберите язык",
	},
	options: {
		"/country": ["Казахстан", "Россия", "Узбекистан", "Кыргызстан"],
		"/address": ["Центр", "Север", "Юг", "Восток", "Запад"],
		"/family": ["Холост / не замужем", "Женат / замужем", "В разводе", "Вдовец / вдова"],
		"/job": ["Учитель", "Врач", "Программист", "Инженер", "Водитель", "Студент"],
	},
	fields: {
		city: "Город",
		country: "Страна",
		age: "Возраст",
		address: "Адрес",
		maritalStatus: "Семейное положение",
		profession: "Профессия",
		currency: "Валюта",
	},
	start: `Привет! Я учебный бот про Promise. Нажимайте кнопки внизу 👇

👤 Профиль — заполнить данные о себе кнопками (необязательно)
🌤 Погода в городе — погода в вашем городе
🌐 Язык — Русский · Қазақша · English · 中文

Или напишите название любого города — пришлю погоду.

Бот сохраняет то, что вы укажете в профиле. Владелец бота может это видеть.`,
	noCity: "Напиши /city и свой город",
	noAge: "Возраст — целое число от 1 до 120. Выберите или напишите ещё раз",
	noCurrency: "Выберите USD или KZT",
	noLanguage: "Выберите язык из списка",
	notSet: "не указано",
	tooLong: (max: number) => `Слишком длинно: не больше ${max} символов`,
	saved: (label: string, value: string | number) => `Запомнил. ${label}: ${value}`,
	savedCity: (city: string) => `Запомнил город: ${city}`,
	languageSet: "Язык: русский",
	mainMenu: "Главное меню",
	cancelled: "Отменил.",
	askForget: "Удалить все ваши настройки?",
	forgot: "Удалил все ваши настройки.",
	profileTitle: "Ваш профиль:",
	almaty: "Алматы",
	cityNotFound: (city: string) => `Не нашёл город «${city}»`,
	fastest: (winner: string) => `Быстрее всех: ${winner}`,
	firstSuccess: (winner: string) => `Первым успешно ответил: ${winner}`,
	catDown: "Кот сегодня недоступен 🐱",
	issStrange: "МКС прислала странный ответ",
	overOcean: "над океаном 🌊",
	overCountry: (code: string) => `над страной с кодом ${code}`,
	iss: (where: string, lat: string, lon: string, height: number, speed: number) =>
		`🛰 МКС сейчас ${where}\nШирота ${lat}, долгота ${lon}\nВысота ${height} км, скорость ${speed} км/ч`,
	askName: "Как вас зовут? (10 секунд)",
	hello: (name: string) => `Привет, ${name}! 👋`,
	noAnswer: "Не дождался 😴",
};

export type Texts = typeof ru;

const kk: Texts = {
	buttons: {
		"/all": "🛒 Бәрі бірден",
		"/settled": "📋 Есеп",
		"/race": "🏁 Жарыс",
		"/any": "🥇 Бірінші сәтті",
		"/chain": "🔗 Тізбек",
		"/iss": "🛰 ХҒС қайда",
		"/ask": "🙋 Есімді сұрау",
		"/weather": "🌤 Қаладағы ауа райы",
		"/profile": "👤 Профиль",
		"/language": "🌐 Тіл",
		"/city": "🏙 Қала",
		"/country": "🌍 Ел",
		"/age": "🎂 Жас",
		"/address": "🏠 Мекенжай",
		"/family": "💍 Отбасы жағдайы",
		"/job": "💼 Мамандық",
		"/currency": "💱 Валюта",
		"/forget_ask": "🗑 Бәрін өшіру",
		"/menu": "⬅️ Артқа",
		"/cancel": "❌ Бас тарту",
		"/forget": "✅ Иә, өшіру",
	},
	questions: {
		"/city": "Қаланы таңдаңыз немесе өзіңіздікін жазыңыз",
		"/country": "Елді таңдаңыз немесе өзіңіздікін жазыңыз",
		"/age": "Жасыңызды таңдаңыз немесе жазыңыз",
		"/address": "Ауданды таңдаңыз немесе өзіңіздікін жазыңыз",
		"/family": "Отбасы жағдайыңызды таңдаңыз немесе жазыңыз",
		"/job": "Мамандықты таңдаңыз немесе өзіңіздікін жазыңыз",
		"/currency": "Валютаны таңдаңыз",
		"/language": "Тілді таңдаңыз",
	},
	options: {
		"/country": ["Қазақстан", "Ресей", "Өзбекстан", "Қырғызстан"],
		"/address": ["Орталық", "Солтүстік", "Оңтүстік", "Шығыс", "Батыс"],
		"/family": ["Бойдақ / тұрмыс құрмаған", "Үйленген / тұрмыста", "Ажырасқан", "Жесір"],
		"/job": ["Мұғалім", "Дәрігер", "Бағдарламашы", "Инженер", "Жүргізуші", "Студент"],
	},
	fields: {
		city: "Қала",
		country: "Ел",
		age: "Жас",
		address: "Мекенжай",
		maritalStatus: "Отбасы жағдайы",
		profession: "Мамандық",
		currency: "Валюта",
	},
	start: `Сәлем! Мен Promise туралы оқу ботымын. Төмендегі батырмаларды басыңыз 👇

👤 Профиль — өзіңіз туралы деректерді батырмалармен толтыру (міндетті емес)
🌤 Қаладағы ауа райы — сіздің қалаңыздағы ауа райы
🌐 Тіл — Русский · Қазақша · English · 中文

Немесе кез келген қаланың атын жазыңыз — ауа райын жіберемін.

Бот профильде көрсеткеніңізді сақтайды. Бот иесі оны көре алады.`,
	noCity: "/city деп жазып, қалаңызды көрсетіңіз",
	noAge: "Жас — 1-ден 120-ға дейінгі бүтін сан. Таңдаңыз немесе қайта жазыңыз",
	noCurrency: "USD немесе KZT таңдаңыз",
	noLanguage: "Тізімнен тілді таңдаңыз",
	notSet: "көрсетілмеген",
	tooLong: (max) => `Тым ұзын: ${max} таңбадан аспауы керек`,
	saved: (label, value) => `Есте сақтадым. ${label}: ${value}`,
	savedCity: (city) => `Қаланы есте сақтадым: ${city}`,
	languageSet: "Тіл: қазақша",
	mainMenu: "Басты мәзір",
	cancelled: "Бас тартылды.",
	askForget: "Барлық баптауларыңызды өшіру керек пе?",
	forgot: "Барлық баптауларыңыз өшірілді.",
	profileTitle: "Сіздің профиліңіз:",
	almaty: "Алматы",
	cityNotFound: (city) => `«${city}» қаласы табылмады`,
	fastest: (winner) => `Ең жылдамы: ${winner}`,
	firstSuccess: (winner) => `Бірінші болып сәтті жауап берген: ${winner}`,
	catDown: "Мысық бүгін қолжетімсіз 🐱",
	issStrange: "ХҒС түсініксіз жауап жіберді",
	overOcean: "мұхит үстінде 🌊",
	overCountry: (code) => `коды ${code} елдің үстінде`,
	iss: (where, lat, lon, height, speed) =>
		`🛰 ХҒС қазір ${where}\nЕндік ${lat}, бойлық ${lon}\nБиіктігі ${height} км, жылдамдығы ${speed} км/сағ`,
	askName: "Атыңыз кім? (10 секунд)",
	hello: (name) => `Сәлем, ${name}! 👋`,
	noAnswer: "Жауап күтіп ала алмадым 😴",
};

const en: Texts = {
	buttons: {
		"/all": "🛒 All at once",
		"/settled": "📋 Report",
		"/race": "🏁 Race",
		"/any": "🥇 First success",
		"/chain": "🔗 Chain",
		"/iss": "🛰 Where is the ISS",
		"/ask": "🙋 Ask my name",
		"/weather": "🌤 Weather in my city",
		"/profile": "👤 Profile",
		"/language": "🌐 Language",
		"/city": "🏙 City",
		"/country": "🌍 Country",
		"/age": "🎂 Age",
		"/address": "🏠 Address",
		"/family": "💍 Marital status",
		"/job": "💼 Profession",
		"/currency": "💱 Currency",
		"/forget_ask": "🗑 Delete everything",
		"/menu": "⬅️ Back",
		"/cancel": "❌ Cancel",
		"/forget": "✅ Yes, delete",
	},
	questions: {
		"/city": "Choose a city or type your own",
		"/country": "Choose a country or type your own",
		"/age": "Choose your age or type it",
		"/address": "Choose a district or type your own",
		"/family": "Choose your marital status or type your own",
		"/job": "Choose a profession or type your own",
		"/currency": "Choose a currency",
		"/language": "Choose a language",
	},
	options: {
		"/country": ["Kazakhstan", "Russia", "Uzbekistan", "Kyrgyzstan"],
		"/address": ["Center", "North", "South", "East", "West"],
		"/family": ["Single", "Married", "Divorced", "Widowed"],
		"/job": ["Teacher", "Doctor", "Programmer", "Engineer", "Driver", "Student"],
	},
	fields: {
		city: "City",
		country: "Country",
		age: "Age",
		address: "Address",
		maritalStatus: "Marital status",
		profession: "Profession",
		currency: "Currency",
	},
	start: `Hi! I am a study bot about Promise. Use the buttons below 👇

👤 Profile — fill in details about yourself with buttons (optional)
🌤 Weather in my city — the weather where you live
🌐 Language — Русский · Қазақша · English · 中文

Or type the name of any city and I will send its weather.

The bot saves what you put in your profile. The bot owner can see it.`,
	noCity: "Type /city and your city",
	noAge: "Age is a whole number from 1 to 120. Choose or type again",
	noCurrency: "Choose USD or KZT",
	noLanguage: "Choose a language from the list",
	notSet: "not set",
	tooLong: (max) => `Too long: ${max} characters at most`,
	saved: (label, value) => `Saved. ${label}: ${value}`,
	savedCity: (city) => `Saved your city: ${city}`,
	languageSet: "Language: English",
	mainMenu: "Main menu",
	cancelled: "Cancelled.",
	askForget: "Delete all your settings?",
	forgot: "All your settings are deleted.",
	profileTitle: "Your profile:",
	almaty: "Almaty",
	cityNotFound: (city) => `City “${city}” not found`,
	fastest: (winner) => `Fastest: ${winner}`,
	firstSuccess: (winner) => `First successful answer: ${winner}`,
	catDown: "The cat is unavailable today 🐱",
	issStrange: "The ISS sent a strange answer",
	overOcean: "over the ocean 🌊",
	overCountry: (code) => `over the country with code ${code}`,
	iss: (where, lat, lon, height, speed) =>
		`🛰 The ISS is now ${where}\nLatitude ${lat}, longitude ${lon}\nAltitude ${height} km, speed ${speed} km/h`,
	askName: "What is your name? (10 seconds)",
	hello: (name) => `Hello, ${name}! 👋`,
	noAnswer: "I did not get an answer 😴",
};

const zh: Texts = {
	buttons: {
		"/all": "🛒 一次全部",
		"/settled": "📋 报告",
		"/race": "🏁 竞速",
		"/any": "🥇 首个成功",
		"/chain": "🔗 链式调用",
		"/iss": "🛰 空间站在哪",
		"/ask": "🙋 问我名字",
		"/weather": "🌤 我的城市天气",
		"/profile": "👤 个人资料",
		"/language": "🌐 语言",
		"/city": "🏙 城市",
		"/country": "🌍 国家",
		"/age": "🎂 年龄",
		"/address": "🏠 地址",
		"/family": "💍 婚姻状况",
		"/job": "💼 职业",
		"/currency": "💱 货币",
		"/forget_ask": "🗑 全部删除",
		"/menu": "⬅️ 返回",
		"/cancel": "❌ 取消",
		"/forget": "✅ 是的，删除",
	},
	questions: {
		"/city": "请选择城市，或自己输入",
		"/country": "请选择国家，或自己输入",
		"/age": "请选择年龄，或自己输入",
		"/address": "请选择区域，或自己输入",
		"/family": "请选择婚姻状况，或自己输入",
		"/job": "请选择职业，或自己输入",
		"/currency": "请选择货币",
		"/language": "请选择语言",
	},
	options: {
		"/country": ["哈萨克斯坦", "俄罗斯", "乌兹别克斯坦", "吉尔吉斯斯坦"],
		"/address": ["市中心", "北区", "南区", "东区", "西区"],
		"/family": ["未婚", "已婚", "离异", "丧偶"],
		"/job": ["教师", "医生", "程序员", "工程师", "司机", "学生"],
	},
	fields: {
		city: "城市",
		country: "国家",
		age: "年龄",
		address: "地址",
		maritalStatus: "婚姻状况",
		profession: "职业",
		currency: "货币",
	},
	start: `你好！我是一个关于 Promise 的学习机器人。请使用下方按钮 👇

👤 个人资料 — 用按钮填写个人信息（可不填）
🌤 我的城市天气 — 你所在城市的天气
🌐 语言 — Русский · Қазақша · English · 中文

也可以直接输入任意城市名称，我会发送天气。

机器人会保存你在个人资料中填写的内容，机器人所有者可以看到。`,
	noCity: "请输入 /city 和你的城市",
	noAge: "年龄应为 1 到 120 的整数。请重新选择或输入",
	noCurrency: "请选择 USD 或 KZT",
	noLanguage: "请从列表中选择语言",
	notSet: "未填写",
	tooLong: (max) => `太长了：最多 ${max} 个字符`,
	saved: (label, value) => `已保存。${label}：${value}`,
	savedCity: (city) => `已保存城市：${city}`,
	languageSet: "语言：中文",
	mainMenu: "主菜单",
	cancelled: "已取消。",
	askForget: "要删除你的全部设置吗？",
	forgot: "你的全部设置已删除。",
	profileTitle: "你的个人资料：",
	almaty: "阿拉木图",
	cityNotFound: (city) => `找不到城市“${city}”`,
	fastest: (winner) => `最快的是：${winner}`,
	firstSuccess: (winner) => `首个成功响应：${winner}`,
	catDown: "猫今天不在 🐱",
	issStrange: "空间站返回了异常数据",
	overOcean: "在海洋上空 🌊",
	overCountry: (code) => `在代码为 ${code} 的国家上空`,
	iss: (where, lat, lon, height, speed) =>
		`🛰 空间站现在${where}\n纬度 ${lat}，经度 ${lon}\n高度 ${height} 公里，速度 ${speed} 公里/小时`,
	askName: "你叫什么名字？（10 秒）",
	hello: (name) => `你好，${name}！👋`,
	noAnswer: "没有等到回答 😴",
};

export const TEXTS: Record<Lang, Texts> = { ru, kk, en, zh };
