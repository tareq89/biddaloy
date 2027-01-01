"""Builds the Epic 103 mockup pages from the redesign-page starters. Run: python3 build.py
Fake names only. Each page is <slug>/mockup.html; shoot.mjs writes <slug>/_render.html (the clickable copy)."""
import pathlib, re
here = pathlib.Path(__file__).parent
kit = here.parents[2] / ".claude/skills/redesign-page"

BTN = "inline-flex h-11 items-center justify-center gap-2 rounded-md px-4 font-medium md:h-8 md:px-3 "
P, O, D = "bg-primary text-primary-foreground", "border border-border-functional bg-surface text-text-primary", "bg-destructive text-destructive-foreground"
def b(text, kind=O, to=None, icon=None, extra=""):
    i = f'<i data-lucide="{icon}"></i>' if icon else ""
    if to: return f'<a href="../{to}/_render.html" class="{BTN}{kind} {extra}">{i}{text}</a>'
    return f'<button type="button" class="{BTN}{kind} {extra}">{i}{text}</button>'
def card(x): return f'<section class="flex flex-col gap-3 rounded-lg border border-border-subtle bg-surface p-4 shadow-e1 md:p-5">{x}</section>'
def field(label, value, hint=""):
    h = f'<p class="text-caption text-text-secondary">{hint}</p>' if hint else ""
    return f'<div class="flex flex-col gap-1.5"><label class="text-label">{label}</label><input aria-label="{label}" value="{value}" class="h-11 w-full rounded-md border border-border-functional bg-surface px-3 text-body-lg md:h-8 md:text-body">{h}</div>'
def badge(t, tone="pending"): return f'<span class="inline-flex w-fit rounded-full bg-muted px-2 py-0.5 text-caption">{t}</span>'
def row(main, sub, actions): return f'<li class="flex flex-col gap-2 py-3 md:flex-row md:items-center md:justify-between"><div class="min-w-0"><p class="font-medium">{main}</p><p class="text-caption text-text-secondary">{sub}</p></div><div class="flex flex-wrap gap-2">{actions}</div></li>'
def ul(x): return f'<ul class="divide-y divide-border-subtle">{x}</ul>'
def dialog(title, body, actions, alert=False):
    return f'<div role="{"alertdialog" if alert else "dialog"}" aria-label="{title}" class="mx-auto flex w-full max-w-140 flex-col gap-4 rounded-lg border border-border-subtle bg-surface p-5 shadow-e3"><h2 class="text-h2">{title}</h2>{body}<div class="flex flex-col-reverse gap-2 md:flex-row md:justify-end">{actions}</div></div>'

def period(no, time, what, lesson, taught):
    state = badge("পড়ানো হয়েছে ✓") if taught else badge("বাকি আছে")
    act = (b("রেকর্ড মুছুন", O, "lesson-remove", "trash-2") if taught else
           b("পড়ানো হয়েছে", P, "today-done", "check")) + b("বাড়ির কাজ দিন", O, "give", "book-open")
    return card(f'<div class="flex justify-between gap-2"><p class="text-label text-text-secondary">{no} পিরিয়ড · {time}</p>{state}</div><p class="font-semibold">{what}</p><p class="text-caption text-text-secondary">আজকের পাঠ: {lesson}</p><div class="grid grid-cols-2 gap-2 md:flex">{act}</div>')

pages = {}
pages["today"] = ("staff", "academics.routine", "আজ", "বৃহস্পতিবার, ৩১ ডিসেম্বর",
    period("১ম", "৯:০০–৯:৪৫", "ষষ্ঠ শ্রেণি (ক) · গণিত", "ভগ্নাংশের যোগ", True) +
    period("২য়", "৯:৪৫–১০:৩০", "সপ্তম শ্রেণি (খ) · গণিত", "সরল সমীকরণ", False) +
    card('<h2 class="text-h2">দেখা বাকি</h2>' + ul(row("অনুশীলনী ৩.২", "ষষ্ঠ (ক) · ৪ জন ছবি পাঠিয়েছে", b("দেখুন", O, "check"))) +
         '<p class="text-caption text-text-secondary">সাপ্তাহিক রুটিন নিচে আগের মতোই থাকবে।</p>'))
pages["give"] = ("staff", "academics.homework", "বাড়ির কাজ দিন", "সপ্তম শ্রেণি (খ) · গণিত",
    card(field("শিরোনাম", "অনুশীলনী ৪.১, প্রশ্ন ১–৫") + field("বিস্তারিত (ইচ্ছা হলে)", "") +
         field("জমার তারিখ", "৭ জানুয়ারি ২০২৭", "স্কুলের নিয়ম: ৭ দিন") + field("যেভাবে দেখবেন", "হয়েছে / হয়নি", "স্কুলের নিয়ম") +
         '<div class="flex flex-col gap-2 md:flex-row md:justify-end">' + b("বাতিল", O, "today") + b("কাজ দিন", P, "today") + "</div>"))
def pupil(n, sent, checked):
    files = b("ছবি ১", O, "photo", "image") + b("ছবি ২", O, "photo", "image") if sent else ""
    return row(n, "ছবি পাঠিয়েছে" if sent else "ছবি পাঠায়নি (খাতায় দেখুন)", (f'<div class="flex w-full gap-2 md:w-auto">{files}</div>' if files else "") + '<div class="grid w-full grid-cols-2 gap-2 md:flex md:w-auto">' + b("হয়েছে", P if checked else O, None, "check") + b("হয়নি") + "</div>")
pages["check"] = ("staff", "academics.homework", "অনুশীলনী ৩.২", "ষষ্ঠ শ্রেণি (ক) · জমা ৩০ ডিসেম্বর",
    card(ul(pupil("১. আনিকা (নমুনা)", True, False) + pupil("২. বিপুল (নমুনা)", True, True) + pupil("৩. চম্পা (নমুনা)", False, False)) +
         '<div class="flex justify-end">' + b("সংরক্ষণ করুন", P, "today") + "</div>"))
def hw(n, extra, btn): return card(f'<p class="text-caption text-text-secondary">{n}</p><h2 class="text-h2">অনুশীলনী ৩.২</h2><p class="text-caption text-text-secondary">জমা: ৩ জানুয়ারি</p>{extra}{btn}')
pages["portal"] = ("portal", "portal.homework", "বাড়ির কাজ", "আনিকা (নমুনা) · ষষ্ঠ শ্রেণি",
    hw("গণিত", badge("পাঠানো হয়নি"), b("ছবি পাঠান", P, "portal-sent", "camera", "w-full md:w-fit")) +
    hw("বাংলা", '<p>ছবি ১, ছবি ২ পাঠানো হয়েছে</p>', b("ছবি বদলান", O, None, "camera", "w-full md:w-fit")) +
    hw("ইংরেজি", badge("শিক্ষক দেখেছেন ✓") + '<p class="text-caption text-text-secondary">দেখা হয়ে গেলে ছবি আর বদলানো যায় না।</p>', ""))
pages["hw-edit"] = ("staff", "academics.homework", "বাড়ির কাজ সম্পাদনা", "অনুশীলনী ৩.২",
    dialog("কাজ বদলান", field("শিরোনাম", "অনুশীলনী ৩.২") + field("বিস্তারিত", "প্রশ্ন ১–১০") +
           field("যেভাবে দেখবেন", "হয়েছে / হয়নি", "খাতা দেখা শুরু হয়েছে, তাই এটি আর বদলানো যাবে না।"), b("বাতিল") + b("সংরক্ষণ করুন", P)) +
    dialog("কাজটি মুছবেন?", "<p>১২ জন শিক্ষার্থী জমা দিয়েছে। তাদের জমা রেখে দেওয়া হবে, তবে কাজটি আর কেউ দেখবে না।</p>", b("বাতিল") + b("মুছুন", D, None, "trash-2"), True) +
    dialog("শুধু আপনার শাখা থেকে সরাবেন?", "<p>এই কাজটি অন্য শাখাতেও দেওয়া আছে। সেখানে থেকে যাবে।</p>", b("বাতিল") + b("আমার শাখা থেকে সরান", D), True))
pages["lesson-remove"] = ("staff", "academics.routine", "আজ", "পাঠের রেকর্ড মোছা",
    dialog("এই রেকর্ড মুছবেন?", "<p>সপ্তম (খ) · গণিত · ২য় পিরিয়ড — “পড়ানো হয়েছে” রেকর্ডটি সরানো হবে। পরে আবার চিহ্নিত করতে পারবেন।</p>", b("বাতিল", O, "today") + b("মুছুন", D, "today", "trash-2"), True))
pages["topic-blocked"] = ("staff", "academics.syllabus", "সিলেবাস", "ষষ্ঠ শ্রেণি · গণিত",
    card('<div role="alert" class="rounded-md border border-border-functional bg-muted p-3"><p class="font-medium">“ভগ্নাংশ” মোছা যাবে না। এই পাঠ-পরিকল্পনাগুলো এটি ব্যবহার করছে:</p>' +
         ul(row("ষষ্ঠ (ক) · গণিত", "প্রথম সাময়িক", b("পরিকল্পনা খুলুন")) + row("ষষ্ঠ (খ) · গণিত", "প্রথম সাময়িক", b("পরিকল্পনা খুলুন"))) +
         '<p>প্রতিটি পরিকল্পনার পাঠ থেকে বিষয়টি সরিয়ে তারপর মুছুন।</p></div>') +
    dialog("পাঠ সম্পাদনা", field("পাঠের নাম", "ভগ্নাংশের যোগ") + field("সিলেবাসের বিষয়", "ভগ্নাংশ") + b("বিষয় সরান", O, None, "x"), b("বাতিল") + b("সংরক্ষণ করুন", P)))
def lesson(n, t): return row(f"{n}. {t}", "২ পিরিয়ড", ''.join(f'<button type="button" aria-label="{a}" class="{BTN}{O}"><i data-lucide="{i}"></i></button>' for a, i in (("উপরে", "arrow-up"), ("নিচে", "arrow-down"), ("সম্পাদনা", "pencil"), ("মুছুন", "trash-2"))))
pages["template-lessons"] = ("staff", "academics.syllabus", "নমুনা পরিকল্পনার পাঠ", "ষষ্ঠ শ্রেণি · গণিত",
    card('<p class="text-text-secondary">এখানে বদলালে আগে কপি করা পরিকল্পনা বদলাবে না।</p>' + ul(lesson("১", "ভগ্নাংশ") + lesson("২", "দশমিক") + lesson("৩", "শতকরা")) +
         '<div class="flex flex-col gap-2 md:flex-row md:justify-between">' + b("পাঠ যোগ করুন", O, None, "plus") + b("সংরক্ষণ করুন", P) + "</div>"))
def check(label, on, note=""):
    return f'<div><label class="flex min-h-11 items-center gap-3 md:min-h-8"><input type="checkbox" {"checked" if on else ""} class="size-5">{label}</label><p class="text-caption text-text-secondary">{note}</p></div>'
pages["settings"] = ("staff", "administration.settings", "বাড়ির কাজ ও পাঠ-পরিকল্পনা", "পুরো স্কুলের নিয়ম",
    card('<h2 class="text-h2">বাড়ির কাজ</h2>' + field("জমা দেওয়ার সময় (দিন)", "৭") + field("যেভাবে দেখবেন", "হয়েছে / হয়নি") +
         check("নতুন কাজ দিলে অভিভাবককে SMS", True) + check("কাজ জমা না দিলে অভিভাবককে SMS", False)) +
    card('<h2 class="text-h2">পাঠ-পরিকল্পনা</h2>' + field("পাঠ চিহ্নিত করার শেষ সময়", "বিকাল ৫:০০") + field("শিক্ষককে মনে করিয়ে দিন", "বিকাল ৪:০০") +
         check("সাপ্তাহিক সারসংক্ষেপ অভিভাবককে SMS", False)) +
    '<div class="flex justify-end">' + b("সংরক্ষণ করুন", P) + "</div>")
def inh(x, custom=False): return f'<div class="flex flex-col gap-1">{x}<p class="text-caption text-text-secondary">{"এই শাখার নিজের নিয়ম" if custom else "স্কুলের নিয়ম চলছে"}</p>{b("স্কুলের নিয়মে ফিরুন", O, None, "rotate-ccw", "w-fit") if custom else ""}</div>'
pages["section-card"] = ("staff", "academics.myClass", "আমার শ্রেণি", "ষষ্ঠ শ্রেণি (ক)",
    card('<h2 class="text-h2">বাড়ির কাজের নিয়ম</h2>' + inh(field("জমা দেওয়ার সময় (দিন)", "৩", "স্কুলের নিয়ম: ৭"), True) +
         inh(field("যেভাবে দেখবেন", "হয়েছে / হয়নি")) + inh(check("নতুন কাজ দিলে অভিভাবককে SMS", True)) +
         check("কাজ জমা না দিলে অভিভাবককে SMS", False, "স্কুল এটি বন্ধ রেখেছে।") + '<div class="flex justify-end">' + b("সংরক্ষণ করুন", P) + "</div>"))

pages["today-done"] = (*pages["today"][:4], pages["today"][4].replace(period("২য়", "৯:৪৫–১০:৩০", "সপ্তম শ্রেণি (খ) · গণিত", "সরল সমীকরণ", False), period("২য়", "৯:৪৫–১০:৩০", "সপ্তম শ্রেণি (খ) · গণিত", "সরল সমীকরণ", True)))
pages["photo"] = ("staff", "academics.homework", "ছবি ১", "আনিকা (নমুনা) · অনুশীলনী ৩.২",
    card('<div class="flex h-96 items-center justify-center rounded-md bg-muted text-text-secondary">খাতার ছবি (নমুনা)</div>' + b("তালিকায় ফিরুন", O, "check", "arrow-left")))
pages["portal-sent"] = ("portal", "portal.homework", "বাড়ির কাজ", "আনিকা (নমুনা) · ষষ্ঠ শ্রেণি",
    hw("গণিত", "<p role=\"status\">ছবি পাঠানো হয়েছে ✓</p>", b("ছবি বদলান", O, None, "camera", "w-full md:w-fit")))
starters = {"staff": (kit / "starter.html").read_text(), "portal": (kit / "starter-portal.html").read_text()}
for slug, (shell, nav, title, sub, body) in pages.items():
    main = (f'<main id="main-content" class="min-w-0 flex-1 p-4 md:p-6"><div class="mx-auto w-full max-w-3xl space-y-4">'
            f'<header><h1 class="text-h1">{title}</h1><p class="mt-0.5 text-text-secondary">{sub}</p></header>{body}</div></main>')
    html = re.sub(r"<main id=.*?</main>", lambda m: main, starters[shell], count=1, flags=re.S)
    html = html.replace(' aria-current="page" class=', ' class=')
    html = html.replace(f'data-nav="{nav}" class=', f'data-nav="{nav}" aria-current="page" class=')
    if "<details" in html:
        html = re.sub(r"<details([^>]*?) open(?=[ >])", r"<details\1", html)
        parts = html.split("<details")
        for k in range(1, len(parts)):
            if 'aria-current="page"' in parts[k].split("</details>")[0]:
                parts[k] = " open" + parts[k]
        html = "<details".join(parts)
    (here / slug).mkdir(exist_ok=True)
    (here / slug / "mockup.html").write_text(html)
print(*pages)
