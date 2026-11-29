/* ENA Plus: interface language. Pages are translated at build time; this file
   only covers text written by the scripts (form messages, quotes, live readings)
   and remembers the visitor's language choice.
   ENA_T("text") returns the translation for the page's <html lang>, or the text itself. */
(function () {
  "use strict";

  var lang = (document.documentElement.getAttribute("lang") || "en").slice(0, 2);
  var LOCALE = { en: "en-NG", fr: "fr-FR", ar: "ar-u-nu-latn" };

  var D = {
    fr: {
      "Switch to day theme": "Passer au thème clair",
      "Switch to night theme": "Passer au thème sombre",
      "Close menu": "Fermer le menu",
      "Open menu": "Ouvrir le menu",
      "We couldn't complete that just now. Please try again in a moment, or email info@enapoint.com.": "Nous n’avons pas pu terminer l’opération. Réessayez dans un instant ou écrivez à info@enapoint.com.",
      "You appear to be offline. Check your connection and try again.": "Vous semblez hors ligne. Vérifiez votre connexion et réessayez.",
      "Status unavailable": "Statut indisponible",
      "On application": "Sur demande",
      "Sales support included": "Accompagnement commercial inclus",
      "Request a quote": "Demander un devis",
      "No products published yet.": "Aucun produit publié pour le moment.",
      "Pricing on request": "Tarifs sur demande",
      "Our sales team will send current pricing and availability.": "Notre équipe commerciale vous enverra les tarifs et disponibilités actuels.",
      "I would like pricing and availability for {0}.": "Je souhaite connaître le prix et la disponibilité de {0}.",
      "Request a quote for {0}": "Demander un devis pour {0}",
      "No updates yet.": "Aucune actualité pour le moment.",
      "Latest": "Nouveau",
      "Updates are unavailable right now.": "Les actualités sont indisponibles pour le moment.",
      "Units": "Unités",
      "Service charge": "Frais de service",
      "Tariff": "Tarif",
      "Creating the transaction…": "Création de la transaction…",
      "Redirecting to checkout…": "Redirection vers le paiement…",
      "Sending…": "Envoi…",
      "Thank you — your message has been sent. We reply within one working day.": "Merci, votre message a bien été envoyé. Nous répondons sous un jour ouvré.",
      "8–12 weeks": "8 à 12 semaines",
      "4–6 months": "4 à 6 mois",
      "7–10 months": "7 à 10 mois",
      "PV array": "Champ photovoltaïque",
      "Storage": "Stockage",
      "Prepaid meters": "Compteurs prépayés",
      "Build window": "Délai de réalisation",
      "Please confirm the details and consent to continue.": "Veuillez confirmer les informations et donner votre accord pour continuer.",
      "Please fill in {0}.": "Veuillez renseigner : {0}.",
      "all required fields": "tous les champs obligatoires",
      "The meter number should be 6 to 20 digits.": "Le numéro de compteur doit comporter de 6 à 20 chiffres.",
      "Please enter a valid email address.": "Veuillez saisir une adresse e-mail valide.",
      "Please enter a valid phone number.": "Veuillez saisir un numéro de téléphone valide.",
      "Registering your meter…": "Enregistrement de votre compteur…",
      "kWh on the meter": "kWh sur le compteur",
      "Status": "Statut",
      "Online": "En ligne",
      "Offline": "Hors ligne",
      "Last report": "Dernier relevé",
      "Load now": "Charge actuelle",
      "Energy used": "Énergie consommée",
      "Reported by the meter over the Acrel network": "Relevé transmis par le compteur via le réseau Acrel",
      "Offline meters queue any purchase until they reconnect": "Les compteurs hors ligne mettent les achats en attente jusqu’à leur reconnexion",
      "Check the meter number and try again.": "Vérifiez le numéro de compteur et réessayez.",
      "Reading the meter…": "Lecture du compteur…",
      "Couldn't read that meter right now.": "Impossible de lire ce compteur pour le moment.",
      "Couldn't reach the meter service. Try again shortly.": "Le service compteurs est injoignable. Réessayez dans un instant.",
      "just now": "à l’instant",
      "{0} min ago": "il y a {0} min",
      "{0} h ago": "il y a {0} h",
      "{0} days ago": "il y a {0} jours"
    },
    ar: {
      "Switch to day theme": "التبديل إلى الوضع الفاتح",
      "Switch to night theme": "التبديل إلى الوضع الداكن",
      "Close menu": "إغلاق القائمة",
      "Open menu": "فتح القائمة",
      "We couldn't complete that just now. Please try again in a moment, or email info@enapoint.com.": "تعذّر إتمام العملية الآن. يُرجى المحاولة بعد لحظات أو مراسلتنا على info@enapoint.com.",
      "You appear to be offline. Check your connection and try again.": "يبدو أنك غير متصل بالإنترنت. تحقّق من الاتصال وحاول مجددًا.",
      "Status unavailable": "الحالة غير متاحة",
      "On application": "عند الطلب",
      "Sales support included": "يشمل دعم المبيعات",
      "Request a quote": "اطلب عرض سعر",
      "No products published yet.": "لا توجد منتجات منشورة بعد.",
      "Pricing on request": "الأسعار عند الطلب",
      "Our sales team will send current pricing and availability.": "سيرسل لك فريق المبيعات الأسعار الحالية ومدى التوفر.",
      "I would like pricing and availability for {0}.": "أرغب في معرفة سعر {0} ومدى توفره.",
      "Request a quote for {0}": "اطلب عرض سعر لـ {0}",
      "No updates yet.": "لا توجد مستجدات بعد.",
      "Latest": "الأحدث",
      "Updates are unavailable right now.": "المستجدات غير متاحة حاليًا.",
      "Units": "الوحدات",
      "Service charge": "رسوم الخدمة",
      "Tariff": "التعرفة",
      "Creating the transaction…": "جارٍ إنشاء المعاملة…",
      "Redirecting to checkout…": "جارٍ التحويل إلى صفحة الدفع…",
      "Sending…": "جارٍ الإرسال…",
      "Thank you — your message has been sent. We reply within one working day.": "شكرًا لك، تم إرسال رسالتك. نرد خلال يوم عمل واحد.",
      "8–12 weeks": "8–12 أسبوعًا",
      "4–6 months": "4–6 أشهر",
      "7–10 months": "7–10 أشهر",
      "PV array": "المصفوفة الشمسية",
      "Storage": "التخزين",
      "Prepaid meters": "العدادات مسبقة الدفع",
      "Build window": "مدة التنفيذ",
      "Please confirm the details and consent to continue.": "يُرجى تأكيد البيانات والموافقة للمتابعة.",
      "Please fill in {0}.": "يُرجى تعبئة: {0}.",
      "all required fields": "جميع الحقول المطلوبة",
      "The meter number should be 6 to 20 digits.": "يجب أن يتكوّن رقم العداد من 6 إلى 20 رقمًا.",
      "Please enter a valid email address.": "يُرجى إدخال بريد إلكتروني صالح.",
      "Please enter a valid phone number.": "يُرجى إدخال رقم هاتف صالح.",
      "Registering your meter…": "جارٍ تسجيل عدادك…",
      "kWh on the meter": "كيلوواط ساعة في العداد",
      "Status": "الحالة",
      "Online": "متصل",
      "Offline": "غير متصل",
      "Last report": "آخر قراءة",
      "Load now": "الحمل الحالي",
      "Energy used": "الطاقة المستهلكة",
      "Reported by the meter over the Acrel network": "قراءة مرسلة من العداد عبر شبكة Acrel",
      "Offline meters queue any purchase until they reconnect": "تنتظر العدادات غير المتصلة أي عملية شراء حتى تعود للاتصال",
      "Check the meter number and try again.": "تحقّق من رقم العداد وحاول مجددًا.",
      "Reading the meter…": "جارٍ قراءة العداد…",
      "Couldn't read that meter right now.": "تعذّرت قراءة هذا العداد حاليًا.",
      "Couldn't reach the meter service. Try again shortly.": "تعذّر الوصول إلى خدمة العدادات. حاول بعد قليل.",
      "just now": "الآن",
      "{0} min ago": "قبل {0} دقيقة",
      "{0} h ago": "قبل {0} ساعة",
      "{0} days ago": "قبل {0} أيام"
    }
  };

  function t(text) {
    var table = D[lang];
    var out = (table && table[text]) || text;
    for (var i = 1; i < arguments.length; i++) out = out.split("{" + (i - 1) + "}").join(arguments[i]);
    return out;
  }

  window.ENA_LANG = lang;
  window.ENA_LOCALE = LOCALE[lang] || LOCALE.en;
  window.ENA_T = t;

  // Remember an explicit language choice for a year so the edge redirect respects it.
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("[data-set-lang]");
    if (!a) return;
    document.cookie = "ena_lang=" + a.getAttribute("data-set-lang") + "; path=/; max-age=31536000; samesite=lax; secure";
  });

  // Close the language menu when clicking elsewhere or pressing Escape.
  function closeMenus(except) {
    document.querySelectorAll("[data-lang-switch][open]").forEach(function (d) { if (d !== except) d.removeAttribute("open"); });
  }
  document.addEventListener("click", function (e) {
    closeMenus(e.target.closest ? e.target.closest("[data-lang-switch]") : null);
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeMenus(null); });
})();
