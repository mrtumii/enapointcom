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
      "Qty": "Qté",
      "Quantity of {0}": "Quantité de {0}",
      "Buy {0}": "Acheter {0}",
      "Buy now": "Acheter",
      "Online payment coming soon": "Paiement en ligne bientôt disponible",
      "Get a quote for {0}": "Demander un devis pour {0}",
      "Get a quote": "Demander un devis",
      "Charged in US dollars at checkout ({0}).": "Facturé en dollars américains au paiement ({0}).",
      "Orders above {0} units are charged in US dollars.": "Au-delà de {0} unités, la commande est facturée en dollars américains.",
      "Energy storage": "Stockage d’énergie",
      "Portable power": "Énergie portable",
      "Solar panels": "Panneaux solaires",
      "Signature and custom": "Signature et sur mesure",
      "On request": "Sur demande",
      "Per unit": "À l’unité",
      "Per 200W panel": "Par panneau de 200 W",
      "Custom quote": "Devis personnalisé",
      "VAT included · delivery quoted separately": "TVA incluse · livraison chiffrée à part",
      "Delivery within West Africa only": "Livraison en Afrique de l’Ouest uniquement",
      "Currency": "Devise",
      "Show prices in": "Afficher les prix en",
      "Sales policy": "Conditions de vente",
      "No refunds. Faulty items are replaced.": "Aucun remboursement. Les articles défectueux sont remplacés.",
      "Prices include Nigerian VAT.": "Les prix incluent la TVA nigériane.",
      "Delivery is paid by the customer and quoted per order after you pay; it is not charged at checkout.": "La livraison est à la charge du client et chiffrée pour chaque commande après le paiement ; elle n’est pas facturée au paiement.",
      "Delivery takes about 1 week within West Africa and about 2 weeks outside West Africa, including Europe.": "Livraison en 1 semaine environ en Afrique de l’Ouest et en 2 semaines environ ailleurs, Europe comprise.",
      "Lithium batteries are delivered within West Africa only.": "Les batteries lithium sont livrées en Afrique de l’Ouest uniquement.",
      "Full delivery and returns terms": "Conditions complètes de livraison et de retour",
      "Online payment isn't switched on for this site yet. Request a quote and our sales team will send payment details.": "Le paiement en ligne n’est pas encore activé sur ce site. Demandez un devis et notre équipe commerciale vous enverra les modalités de paiement.",
      "Test mode: no real payments are taken.": "Mode test : aucun paiement réel n’est prélevé.",
      "The catalogue couldn't load.": "Le catalogue n’a pas pu se charger.",
      "Contact sales": "Contacter le service commercial",
      "Opening…": "Ouverture…",
      "We couldn't open the payment page. Please try again.": "Nous n’avons pas pu ouvrir la page de paiement. Veuillez réessayer.",
      "Online top-ups aren't switched on yet. Please try again later or email info@enapoint.com.": "Les recharges en ligne ne sont pas encore activées. Réessayez plus tard ou écrivez à info@enapoint.com.",
      "Card payment isn't switched on for this preview. Your order is saved and staff settle it by hand.": "Le paiement par carte n’est pas activé sur cet aperçu. Votre commande est enregistrée et l’équipe la règle manuellement.",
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
      "Qty": "الكمية",
      "Quantity of {0}": "كمية {0}",
      "Buy {0}": "شراء {0}",
      "Buy now": "اشترِ الآن",
      "Online payment coming soon": "الدفع الإلكتروني قريبًا",
      "Get a quote for {0}": "اطلب عرض سعر لـ {0}",
      "Get a quote": "اطلب عرض سعر",
      "Charged in US dollars at checkout ({0}).": "يُحتسب بالدولار الأمريكي عند الدفع ({0}).",
      "Orders above {0} units are charged in US dollars.": "الطلبات التي تتجاوز {0} وحدات تُحتسب بالدولار الأمريكي.",
      "Energy storage": "تخزين الطاقة",
      "Portable power": "الطاقة المحمولة",
      "Solar panels": "الألواح الشمسية",
      "Signature and custom": "حلول مميزة ومخصّصة",
      "On request": "عند الطلب",
      "Per unit": "للوحدة",
      "Per 200W panel": "لكل لوح 200 واط",
      "Custom quote": "عرض سعر مخصّص",
      "VAT included · delivery quoted separately": "شامل ضريبة القيمة المضافة · التوصيل يُسعَّر منفصلًا",
      "Delivery within West Africa only": "التوصيل داخل غرب أفريقيا فقط",
      "Currency": "العملة",
      "Show prices in": "عرض الأسعار بـ",
      "Sales policy": "سياسة البيع",
      "No refunds. Faulty items are replaced.": "لا استرداد للمبالغ. تُستبدل المنتجات المعيبة.",
      "Prices include Nigerian VAT.": "الأسعار تشمل ضريبة القيمة المضافة النيجيرية.",
      "Delivery is paid by the customer and quoted per order after you pay; it is not charged at checkout.": "يدفع العميل تكلفة التوصيل، وتُسعَّر لكل طلب بعد الدفع؛ ولا تُحتسب عند الدفع.",
      "Delivery takes about 1 week within West Africa and about 2 weeks outside West Africa, including Europe.": "يستغرق التوصيل نحو أسبوع داخل غرب أفريقيا ونحو أسبوعين خارجها، بما في ذلك أوروبا.",
      "Lithium batteries are delivered within West Africa only.": "تُسلَّم بطاريات الليثيوم داخل غرب أفريقيا فقط.",
      "Full delivery and returns terms": "شروط التوصيل والإرجاع كاملة",
      "Online payment isn't switched on for this site yet. Request a quote and our sales team will send payment details.": "الدفع الإلكتروني غير مفعّل على هذا الموقع بعد. اطلب عرض سعر وسيرسل لك فريق المبيعات تفاصيل الدفع.",
      "Test mode: no real payments are taken.": "وضع الاختبار: لا تُحصَّل أي مدفوعات حقيقية.",
      "The catalogue couldn't load.": "تعذّر تحميل الكتالوج.",
      "Contact sales": "تواصل مع المبيعات",
      "Opening…": "جارٍ الفتح…",
      "We couldn't open the payment page. Please try again.": "تعذّر فتح صفحة الدفع. يُرجى المحاولة مرة أخرى.",
      "Online top-ups aren't switched on yet. Please try again later or email info@enapoint.com.": "الشحن الإلكتروني غير مفعّل بعد. حاول لاحقًا أو راسلنا على info@enapoint.com.",
      "Card payment isn't switched on for this preview. Your order is saved and staff settle it by hand.": "الدفع بالبطاقة غير مفعّل في هذه المعاينة. تم حفظ طلبك وسيُسوّيه الفريق يدويًا.",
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
