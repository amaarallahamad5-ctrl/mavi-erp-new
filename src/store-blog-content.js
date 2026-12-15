'use strict';
/* MAVI journal — the public editorial content behind /store/blog.
   Why it exists (owner 10.12): the storefront was 25 product pages of thin
   content, while Egyptians search every day for «تفصيل فستان على مقاس»,
   «مقاسات فستان», «قماش فستان» — queries no product page answers. These
   articles are the answer surface for Google AND the answer engines (GEO).

   Rules for every article (locked by test/store-blog.test.js):
   - ONLY facts that exist in /llms-full.txt or the live UI: lead time
     5–14 business days, deposit by InstaPay/mobile wallet, delivery across
     all Egyptian governorates, measurements in cm, founded 2020, the real
     WhatsApp number. No invented prices, no invented statistics, no
     customer names, no order codes.
   - Internal links: every article links back to /store/ and at least one
     service page — the blog is a hub, not an island.
   - Modern professional Arabic (the same writing bar as فهمي's posts):
     one-line hook, short sentences, no stale brand filler. */

const POSTS = [
  {
    slug: 'made-to-measure-guide',
    title: 'دليل تفصيل الفستان على المقاس: من الفكرة للاستلام',
    description: 'كل خطوات تفصيل فستان على المقاس في مصر: من اختيار التصميم وتسجيل المقاسات، للعربون والتنفيذ والاستلام — شرح واضح من ورشة MAVI.',
    date: '2026-12-10',
    category: 'التفصيل على المقاس',
    sections: [
      { h: 'ليه التفصيل على المقاس غير الفستان الجاهز؟', html:
        '<p>الفستان الجاهز بيتسنّى على مقاسات معيّنة. التفصيل على المقاس بيبدأ من جسمك أنتِ: بتحطي مقاساتك بالسنتيمتر مرة واحدة، والقطعة بتتقصّ عليها هي — مش على مقاس متوسط. الفرق بيبان في الكتف اللي مش بيزحف، والطول اللي بيطلع زي ما طلبتي بالظبط، والخامة اللي تختاريها أنتِ مش المتجر.</p>' },
      { h: 'الخطوة ١: اختاري التصميم', html:
        '<p>ابدئي من <a href="/store/">كتالوج MAVI</a> لو عاجبك موديل جاهز، أو ابعتي صورة تصميمك من <a href="/store/custom-design">صفحة التصميم الخاص</a> — ممكن يكون فستان مناسبات، عباية، أو قطعة من خارج الكتالوج. المهم نعرف اللون والخامة والتعديلات اللي في بالك.</p>' },
      { h: 'الخطوة ٢: سجّلي مقاساتك بالسنتيمتر', html:
        '<p>مقاساتك بتتسجّل مرة واحدة في حسابك وتفضل معاكِ لكل طلب: دوران الصدر، دوران الوسط، دوران الهيب، والطول المطلوب — وأهمها الأربعة دي. عرض الكتف وطول الكم ودوران الذراع اختياريين لكن بيفضل ضمّهم عشان القفّة والكم يقعوا صح. عندك <a href="/store/custom-design">فيديو دقيقتين</a> بيوريكِ الطريقة الصحيحة بيد واحدة على المرآة.</p>' },
      { h: 'الخطوة ٣: المراجعة والعربون', html:
        '<p>بعد ما تبعتي الطلب، بنراجع التفاصيل معاكِ ونأكّد تكلفة التوصيل حسب محافظتك، وبعدين نتفق على العربون. التفصيل ما بيبدأش قبل ما العربون يوصل ويتراجع — دي الطريقة اللي بتحمي طلبك وتحافظ على موعدك.</p>' },
      { h: 'الخطوة ٤: التنفيذ والاستلام', html:
        '<p>مدة التنفيذ عادة من ٥ إلى ١٤ يوم عمل حسب الموديل وتفاصيل الشغل اليدوي. أول ما القطعة تجهز، توصلك لباب البيت في أي محافظة مصرية، أو نتفق على استلام في نفسنا. تابعي حالة طلبك من «طلباتي» في أي وقت.</p>' },
      { h: 'لو حصلت أي مشكلة بعد الاستلام', html:
        '<p>كل قطعة عندنا مضمونة بالشغل نفسه. لو في مشكلة بسببنا وقابلة للإصلاح، بنتحمّل شحن القطعة وإصلاحها وإعادتها بالكامل؛ ولو مش قابلة للإصلاح، بنسترجع المبلغ فورًا. التفاصيل في <a href="/store/returns">سياسة الإصلاح والاسترجاع</a>.</p>' },
    ],
    en: "Made-to-measure starts from your body: save your measurements once, agree the design and the deposit, and the piece is cut for you alone. Production takes 5–14 working days, with delivery to every Egyptian governorate.",
    enFull: {"title":"The Made-to-Measure Dress Guide: From Idea to Delivery","description":"Every step of ordering a made-to-measure dress in Egypt: choosing the design, recording your measurements, the deposit, production and delivery — explained clearly by the MAVI workshop.","sections":[{"h":"Why made-to-measure is different from ready-made","html":"<p>A ready-made dress is cut to standard sizes. A made-to-measure dress starts from your body: you save your measurements in centimetres once, and the piece is cut for you — not for an average. You feel the difference in shoulders that stay put, a hem exactly the length you asked for, and a fabric you chose yourself.</p>"},{"h":"Step 1: choose your design","html":"<p>Start from the <a href=\"/store/\">MAVI catalogue</a> if a style already speaks to you, or send a picture of your own idea from the <a href=\"/store/custom-design\">custom design page</a> — an evening dress, an abaya, or something outside the catalogue. What matters is that we understand the colour, the fabric and the changes you have in mind.</p>"},{"h":"Step 2: save your measurements in centimetres","html":"<p>Your measurements are recorded once in your account and stay with every order: bust, waist, hip and desired length — those four matter most. Shoulder width, sleeve length and arm circumference are optional but worth adding so the neckline and sleeves fall right. Our <a href=\"/store/custom-design\">two-minute video</a> shows the correct one-handed method in front of a mirror.</p>"},{"h":"Step 3: review and deposit","html":"<p>After you send the order, we review the details with you and confirm delivery for your governorate, then agree on the deposit. Sewing never starts before the deposit is received and reviewed — that is what protects your order and your date.</p>"},{"h":"Step 4: production and delivery","html":"<p>Production usually takes 5 to 14 working days depending on the style and the handwork involved. As soon as the piece is ready, it is delivered to your door anywhere in Egypt, or we arrange collection with you. You can follow your order status from “My orders” at any time.</p>"},{"h":"If anything goes wrong after delivery","html":"<p>Every piece is guaranteed by the work itself. If the fault is ours and it can be repaired, we cover shipping, repair and return delivery in full; if it cannot be repaired, we refund you immediately. Details in the <a href=\"/store/returns\">repairs and refunds policy</a>.</p>"}],"faq":[{"q":"How long does a made-to-measure dress take?","a":"5 to 14 working days depending on the style and the handwork involved, starting once the deposit is received."},{"q":"How do I pay the deposit?","a":"By InstaPay or a mobile wallet such as Vodafone Cash; production starts after we review the payment confirmation."},{"q":"Do you deliver everywhere in Egypt?","a":"Yes, we deliver to every Egyptian governorate, and the delivery cost is confirmed with you before you confirm the order and pay the deposit."}]},
    faq: [
      { q: 'كم مدة تفصيل فستان على المقاس؟', a: 'من ٥ إلى ١٤ يوم عمل حسب الموديل وتفاصيل الشغل اليدوي، ويبدأ بعد استلام العربون.' },
      { q: 'إزاي أدفع العربون؟', a: 'بالإنستاباي أو محفظة إلكترونية زي فودافون كاش، وبعد مراجعة تأكيد الدفع يبدأ التنفيذ.' },
      { q: 'هل التوصيل لكل المحافظات؟', a: 'نعم، التوصيل لكل محافظات مصر، وتكلفة التوصيل بتتأكد معاكِ قبل تأكيد الحجز والعربون.' },
    ],
  },
  {
    slug: 'measurements-at-home',
    title: 'إزاي تاخدي مقاساتك بالسنتيمتر في البيت — دليل عملي',
    description: 'طريقة أخذ مقاسات الصدر والوسط والهيب والطول في البيت بالمتر القابل للطي، مع أخطاء شائعة تخلّي الفستان مش مضبوط — دليل MAVI.',
    date: '2026-12-10',
    category: 'المقاسات',
    sections: [
      { h: 'المتر القابل للطي هو أصدق أداة', html:
        '<p>مش محتاجة ستوديو ولا حد يساعدكِ. متر قابل للطي (مازورة) ومرآة بس. قيسِي فوق ملابس خفيفة مش فوق ملابس سميكة، وسيبي المتر مرتخي على الجسم — مش مدفوع جامد، لأن الشد بيديكِ مقاس ناقص وفستان ضيّق.</p>' },
      { h: 'الأربعة مقاسات الأساسية', html:
        '<ul><li><b>دوران الصدر:</b> أفقي حول أوسع نقطة، المتر في نفس مستوى الأرض.</li><li><b>دوران الوسط:</b> عند أضيق نقطة في الخصر، أنفاسكِ عادية مش ساحبة.</li><li><b>دوران الهيب:</b> أفقي حول أوسع نقطة، الرجلين مضمومتين.</li><li><b>الطول المطلوب:</b> من أعلى الكتف لحد الطول اللي تحبيه الفستان — قيسيه وانتِ لابسة حذاء بنفس الارتفاع اللي هتلبسيه.</li></ul>' },
      { h: 'مقاسات بتفصّل الفرق (اختيارية لكن مهمة)', html:
        '<ul><li><b>عرض الكتف:</b> من مفصل الكتف لحد مفصل الكتف التاني فوق الظهر.</li><li><b>طول الكم:</b> من مفصل الكتف لحد الرسغ.</li><li><b>دوران الذراع:</b> عند أضيق نقطة في الذراع.</li></ul><p>الثلاثة دي بيخلي القفّة والكم يقعوا من غير تعديل — خصوصًا في الفساتين كم طويل وفساتين المناسبات.</p>' },
      { h: 'أخطاء شائعة تخلّي المقاس غلط', html:
        '<ul><li>قياس الملابس السميكة فوق الجسم.</li><li>شد المتر على الوسط وأنتِ ساحبة النفس.</li><li>قياس الطول من الرقبة بدل الكتف.</li><li>الاعتماد على مقاس «M» أو «L» — المقاسات الرقمية بالسنتيمتر هي الوحيدة اللي بتوصّل.</li></ul>' },
      { h: 'تسجّليهم مرة واحدة', html:
        '<p>من حسابك في «بياناتي» تقدري تحطي مقاساتك وتحفظيها — وبتفضل معاكِ في كل طلب تاني من غير ما تعيديها. والفيديو الإرشادي في <a href="/store/custom-design">صفحة التصميم الخاص</a> بيوريكِ نفس الخطوات في دقيقتين. ولو لسه محتارة في الموديل، تصفحي <a href="/store/">كتالوج MAVI</a> واختاري اللي عاجبكِ — المقاسات هتسجّليها مرة وتكفي لكل الطلبات.</p>' },
    ],
    en: "You only need a soft tape measure and a mirror. Measure bust, waist, hip and length over light clothing, keep the tape relaxed rather than pulled, and save the numbers once in your account.",
    enFull: {"title":"How to Take Your Measurements at Home in Centimetres — a Practical Guide","description":"How to measure bust, waist, hip and length at home with a soft tape measure, plus the common mistakes that leave a dress fitting badly — a MAVI guide.","sections":[{"h":"A soft tape measure is the most honest tool","html":"<p>You do not need a studio or a helper. A soft tape measure and a mirror are enough. Measure over light clothing, not thick layers, and let the tape sit relaxed against your body — never pulled tight, because tension reads as a smaller measurement and a tighter dress.</p>"},{"h":"The four essential measurements","html":"<ul><li><b>Bust:</b> horizontally around the fullest part, with the tape level with the floor.</li><li><b>Waist:</b> at the narrowest point of your waist, breathing normally — not sucked in.</li><li><b>Hip:</b> horizontally around the fullest part, with your feet together.</li><li><b>Desired length:</b> from the top of the shoulder down to the length you want the dress — measure it wearing shoes of the height you will actually wear.</li></ul>"},{"h":"Measurements that sharpen the fit (optional but important)","html":"<ul><li><b>Shoulder width:</b> from shoulder bone to shoulder bone across the back.</li><li><b>Sleeve length:</b> from the shoulder bone to the wrist.</li><li><b>Arm circumference:</b> around the widest part of the upper arm.</li></ul><p>Those three let the neckline and sleeves fall right without alterations — especially for long-sleeved and occasion dresses.</p>"},{"h":"Common mistakes that ruin a measurement","html":"<ul><li>Measuring over thick clothing.</li><li>Pulling the tape tight at the waist while holding your breath.</li><li>Measuring length from the neck instead of the shoulder.</li><li>Trusting a letter size like “M” or “L” — centimetres are the only numbers that carry your fit.</li></ul>"},{"h":"Record them once","html":"<p>From your account under “My data” you can save your measurements and they stay with every order — no need to repeat them. The <a href=\"/store/custom-design\">two-minute video on the custom design page</a> shows the same steps on camera. Still unsure about the style? Browse the <a href=\"/store/\">MAVI catalogue</a> and pick what you love — the measurements you save once carry every order.</p>"}],"faq":[{"q":"Should I measure over my clothes?","a":"Light clothing or none is best, with the tape relaxed — never pulled tight."},{"q":"Where do I measure the length?","a":"From the top of the shoulder down to the length you want, wearing the shoes you will wear with the dress."},{"q":"Do I need someone to help me?","a":"Not necessarily — a mirror and a soft tape measure are enough, and the video shows the one-handed method."}]},
    faq: [
      { q: 'هل أقيس فوق ملابسي؟', a: 'الأفضل فوق ملابس خفيفة أو على الجسم مباشرة، والمتر مرتخي بدون شد.' },
      { q: 'وين أقيس الطول؟', a: 'من أعلى الكتف لحد الطول المطلوب للفستان، وأنتِ لابسة الحذاء اللي هتلبسيه معاه.' },
      { q: 'هل أحضر حد يساعدني؟', a: 'مش مطلوب — المرآة والمتر القابل للطي يكفوا، وطريقة اليد الواحدة مشروحة في الفيديو.' },
    ],
  },
  {
    slug: 'dress-fabrics-guide',
    title: 'أنواع قماش الفساتين: إيه الأنسب لمناسبتك؟',
    description: 'دليل أنواع قماش الفساتين — شيفون، ساتان، تول، مخمل، كريب — تفاصيل كل قماش ومتى يناسب المناسبات الشتوية والصيفية والتفصيل على المقاس.',
    date: '2026-12-10',
    category: 'الخامات',
    sections: [
      { h: 'القماش بيقرر شكل الفستان قبل القصّة', html:
        '<p>نفس التصميم بيطلع مختلف تمامًا على شيفون كالمخمل. قبل ما تختاري اللون، اقرري نوع القماش — وهو أول سؤال بنسأله في أي طلب تفصيل، لأن بيه بيتحدد هيثبت الفستان ولا هيتموّر، وهيتصرف إزاي في الغسيل والكي.</p>' },
      { h: 'شيفون: خفيف وحركة ناعمة', html:
        '<p>قماش رقيق وشفاف قليلًا، بيتحرك مع الجسم — مثالي لفساتين السهرة والصيف. بيحتاج طبقة تحتية في أغلب القصّات، وبياخد الاتساوي (كريب) بسهولة. اختاري شيفون لو بتحبي الانسيابية مش القوام الثابت.</p>' },
      { h: 'ساتان: لمعة المناسبات', html:
        '<p>سطح ناعم بلمعة هادية بتنعكس الضوء — الاختيار الأول لفساتين المناسبات والخطوبة. بيظهر أي تفصيلة في القصّة، عشان كده بننصح بمقاس مضبوط معاه، وبيتصلّح بالكي على درجة منخفضة من الجهة الداخلية.</p>' },
      { h: 'مخمل وقماش شتوي: دفء وقوام', html:
        '<p>المخمل قماش تقيل شوية بملمس مخملي وثبات عالي — مناسب لفساتين الشتاء والمناسبات الشتوية، وبيعمل قصّات واسعة تبان مرتبة. لو الفستان للشتاء، المخمل أو النسخ التقيلة من الكريب بيوفّروا الدفء من غير طبقات زيادة.</p>' },
      { h: 'تول وكريب: طبقات وتفاصيل', html:
        '<p>التول بيخلي التطريز والطبقات تبان واضحة في فساتين المناسبات، والكريب قماش عملي بيثبت شكله وقليل العناية — مناسب لفساتين المناسبات اليومية والقطع اللي بتتلبس كتير.</p>' },
      { h: 'اختاري حسب المناسبة والموسم', html:
        '<ul><li><b>مناسبات الشتاء:</b> مخمل، أو كريب تقيل — دفء وقوام.</li><li><b>مناسبات الصيف:</b> شيفون، كريب خفيف — تنفّس وحركة.</li><li><b>فساتين السهرة:</b> ساتان أو شيفون بطبقات.</li><li><b>قطع اليوم:</b> كريب عملي سهل الغسيل.</li></ul><p>ومع أي قماش، تقدري تجيبي قماشك الخاص — تفاصيل في <a href="/store/custom-design">صفحة التصميم الخاص</a>، والخامات المتاحة لكل موديل مكتوبة في <a href="/store/">الكتالوج</a>.</p>' },
    ],
    en: "Fabric decides the dress before the cut does: velvet and heavy crepe hold winter shapes, chiffon flows in summer heat, satin gives evening events their sheen. The guide matches each fabric to the right occasion and season.",
    enFull: {"title":"Dress Fabrics Explained: Which One Suits Your Occasion?","description":"A guide to dress fabrics — chiffon, satin, tulle, velvet, crepe — what each one does, and which occasions and seasons they suit best, from the MAVI workshop.","sections":[{"h":"Fabric decides the dress before the cut does","html":"<p>The same design looks completely different in chiffon than in velvet. Before you choose a colour, choose the fabric — it is the first question we ask in any order, because it decides whether the dress holds its shape, and how it behaves in washing and ironing.</p>"},{"h":"Chiffon: light with a soft movement","html":"<p>A light, slightly sheer fabric that moves with you — ideal for evening and summer dresses. It usually needs an underlayer in most cuts and takes pleating easily. Choose chiffon when you love fluid movement more than structure.</p>"},{"h":"Satin: the sheen of occasions","html":"<p>A smooth surface with a soft, quiet sheen — the first choice for engagement and evening dresses. It shows every detail of the cut, which is why we recommend an exact fit with it, and it presses flat with a low iron on the inside.</p>"},{"h":"Velvet and winter fabrics: warmth and structure","html":"<p>Velvet is a slightly heavier fabric with a plush feel and strong stability — it suits winter occasions and carries wide cuts beautifully. For a winter dress, velvet or the heavier crepes give warmth without extra layers.</p>"},{"h":"Tulle and crepe: layers and details","html":"<p>Tulle makes embroidery and layers visible on occasion dresses, while crepe is a practical fabric that holds its shape and asks for little care — right for everyday occasion pieces you wear often.</p>"},{"h":"Choose by occasion and season","html":"<ul><li><b>Winter occasions:</b> velvet or heavy crepe — warmth and structure.</li><li><b>Summer occasions:</b> chiffon or light crepe — breath and movement.</li><li><b>Evening dresses:</b> satin, or chiffon in layers.</li><li><b>Everyday pieces:</b> practical crepe that washes easily.</li></ul><p>With any fabric you can bring your own — details on the <a href=\"/store/custom-design\">custom design page</a> — and the fabrics available for each style are listed in the <a href=\"/store/\">catalogue</a>.</p>"}],"faq":[{"q":"Which fabric suits a winter occasion dress?","a":"Velvet or heavy crepe — they give warmth and hold the shape of the cut without extra layers."},{"q":"Can I bring my own fabric?","a":"Yes, you can share your fabric with the design and we make sure together that it suits the cut you want."},{"q":"Which fabric is easiest to care for?","a":"Crepe generally needs the least care, and every fabric comes with a care card explaining washing and ironing."}]},
    faq: [
      { q: 'إيه أنسب قماش لفستان مناسبة شتوي؟', a: 'المخمل أو الكريب التقيل — بيوفّروا الدفء وبيثبتوا شكل القصّة بدون طبقات زيادة.' },
      { q: 'هل أقدر أحضر قماشي الخاص؟', a: 'نعم، تقدري تشاركي قماشك مع التصميم، ونتأكد معًا إنه مناسب للقصّة المطلوبة.' },
      { q: 'إيه القماش سهل العناية أكثر؟', a: 'الكريب بوجه عام سهل وقليل العناية، وبيتميّز لكل قماش بطاقة عناية توضح الغسيل والكي.' },
    ],
  },
  {
    slug: 'ready-made-vs-custom',
    title: 'الفستان الجاهز ولا التفصيل على المقاس؟',
    description: 'مقارنة واضحة بين الفستان الجاهز والتفصيل على المقاس: المقاس، الخامة، الموعد، والتعديلات — تساعدك تقرري أنهى أنسب لمناسبتك.',
    date: '2026-12-10',
    category: 'دليل',
    sections: [
      { h: 'السؤال مش سعر… السؤال المناسبة', html:
        '<p>الاتنين ليهم مكان. الفستان الجاهز حلو لو مقاسك قريب من الموديل وموعدك قريب. التفصيل على المقاس بيفرق لما الموعد مهم، ولما الصورة اللي في دماغك مش موجودة على الرف.</p>' },
      { h: 'المقاس', html:
        '<ul><li><b>الجاهز:</b> مقاسات معيّنة (S/M/L) — بتشوفي الفستان وتقرري.</li><li><b>المقاس:</b> مقاساتك بالسنتيمتر — الطول والكم والقفّة بيطلعوا زي ما طلبتي بالظبط.</li></ul>' },
      { h: 'الخامة واللون', html:
        '<ul><li><b>الجاهز:</b> الخامة اللي اشتُغل عليها الموديل فقط.</li><li><b>المقاس:</b> تختاري الخامة من خامات MAVI أو تجيبي قماشك، وتحطّي اللون والتعديلات اللي في بالك.</li></ul>' },
      { h: 'الموعد', html:
        '<ul><li><b>الجاهز:</b> فوري — تاخديه زي ما هو.</li><li><b>المقاس:</b> من ٥ إلى ١٤ يوم عمل بعد العربون. لو مناسبتك بعد شهر أو أكتر، دي هادية ومريحة.</li></ul>' },
      { h: 'التعديلات', html:
        '<ul><li><b>الجاهز:</b> تعديل بسيط بس، والقصّة نفسها ثابتة.</li><li><b>المقاس:</b> القصّة بتتبني على مقاسك — لو عايزة كم أطول أو صدر أعلى أو طول مختلف، ده الطبيعي عندنا.</li></ul>' },
      { h: 'الخلاصة', html:
        '<p>لو مقاسك قريب من الموديل والوقت ضيّق — الجاهز كافي. ولو الموعد مريح والتفاصيل مهمة — التفصيل بيديكِ نتيجة أهدأ. تقدري تتصفحي <a href="/store/">الكتالوج</a> أو تبدأي من <a href="/store/custom-design">التصميم الخاص</a>.</p>' },
    ],
    en: "Ready-made works when the fit is close and the date is near. Made-to-measure works when the details matter — your centimetres, your fabric, your colour — with production taking 5–14 working days from the deposit.",
    enFull: {"title":"Ready-Made or Made-to-Measure: Which Dress Is Right for You?","description":"An honest comparison between ready-made and made-to-measure: fit, fabric, timing and alterations — so you can decide which one suits your occasion.","sections":[{"h":"The question is not price — it is suitability","html":"<p>Both have their place. Ready-made is fine when the standard fit is close to yours and your date is near. Made-to-measure wins when the date matters and the picture in your head is not hanging on a shelf.</p>"},{"h":"Fit","html":"<ul><li><b>Ready-made:</b> fixed sizes (S/M/L) — you look and decide.</li><li><b>Made-to-measure:</b> your measurements in centimetres — length, sleeve and neckline come out exactly as you asked.</li></ul>"},{"h":"Fabric and colour","html":"<ul><li><b>Ready-made:</b> only the fabric the style was made in.</li><li><b>Made-to-measure:</b> you choose from MAVI fabrics or bring your own, and set the colour and the changes you want.</li></ul>"},{"h":"Timing","html":"<ul><li><b>Ready-made:</b> immediate — you take it as it is.</li><li><b>Made-to-measure:</b> 5 to 14 working days after the deposit. If your event is a month away or more, it is a calm, comfortable choice.</li></ul>"},{"h":"Alterations","html":"<ul><li><b>Ready-made:</b> small tweaks only, and the cut itself stays fixed.</li><li><b>Made-to-measure:</b> the cut is built on your measurements — a longer sleeve, a higher neckline or a different length is simply normal here.</li></ul>"},{"h":"The bottom line","html":"<p>If the standard fit is close and time is tight, ready-made is enough. If the date is comfortable and the details matter, made-to-measure gives you the calmer result. Browse the <a href=\"/store/\">catalogue</a> or start from <a href=\"/store/custom-design\">the custom design page</a>.</p>"}],"faq":[{"q":"Is ready-made always cheaper?","a":"Not necessarily — price depends on the style and the fabric, and every piece in the catalogue shows its price before delivery."},{"q":"Can I alter a ready-made dress?","a":"Small alterations are possible, but the core cut stays fixed — which is why made-to-measure starts from zero when you want different details."},{"q":"Is made-to-measure more expensive?","a":"It starts from a style with its fabric and details, and we confirm the final price with you before the deposit."}]},
    faq: [
      { q: 'هل الفستان الجاهز أرخص؟', a: 'مش شرط — السعر بيعتمد على الموديل والخامة، وكل قطعة في الكتالوج بسعرها المكتوب قبل التوصيل.' },
      { q: 'هل أقدر أعدّل فستان جاهز؟', a: 'ممكن تعديلات بسيطة، لكن القصّة الأساسية ثابتة — عشان كده التفصيل بيبدأ من الصفر لو عايزة تفاصيل مختلفة.' },
      { q: 'هل التفصيل أغلى؟', a: 'التفصيل بيبدأ من موديل خامته وتفاصيله، وبنأكّد السعر النهائي معاكِ قبل العربون.' },
    ],
  },
  {
    slug: 'care-after-delivery',
    title: 'عناية بفستانك بعد الاستلام: غسيل وتخزين وكي',
    description: 'إزاي تحفظي فستان المناسبات بعد الاستلام: بطاقة العناية، طريقة الغسيل المناسب لكل قماش، التعليق والتخزين بعيدًا عن الشمس — نصائح من MAVI.',
    date: '2026-12-10',
    category: 'العناية',
    sections: [
      { h: 'أول حاجة: اقرئي بطاقة العناية', html:
        '<p>كل مرة تستلمي القطعة، جرّبي تشوفي بطاقة العناية المرفقة إن وُجدت — هي بتقولكِ الغسيل والكي المناسبين لنوع قماشك بالذات. لو القماش من اختيارك، نصيحتنا العامة تحت هتفيدكِ.</p>' },
      { h: 'الغسيل', html:
        '<ul><li><b>شيفون وساتان وتول:</b> غسيل يدوي بمياه باردة أو تنظيف جاف — الغسيل الدوّار بيخلي الشغل اليدوي والطبقات يتعبوا.</li><li><b>كريب وقطن:</b> غسيل يدوي بارد أو دوّار على برنامج لطيف.</li><li><b>مخمل:</b> تنظيف جاف أفضل عشان الملمس يفضل زي ما هو.</li></ul><p>ومهما كان القماش: اقلعي أي مجوهرات أو إكسسوارات بتلمس القماش، وتجنبي المبيض المباشر.</p>' },
      { h: 'التعقيم والرائحة', html:
        '<p>مش لازم غسيل بعد كل لبس. علقية الفستان في مكان مفتوح لساعتين بيكفي في أغلب الحالات. لو رائحة سجائر أو طعام لمست القماش، التنظيف الجاف أرحم من الغسيل المتكرر.</p>' },
      { h: 'التعليق والتخزين', html:
        '<ul><li>علّقي الفستان على علاقة واسعة مش متضيّقة — الكتف مش بيتخربش.</li><li>ابعديه عن الشمس المباشرة والرطوبة، وخزنيه في مكان جاف.</li><li>افتح الملابس المضغوطة قبل التخزين عشان التجاعيد ما تثبتش.</li><li>القطع المطرّزة أو بكسرات كثيرة: خزنيها مسطّحة على رف بدل التعليق الطويل.</li></ul>' },
      { h: 'الكي بالطريقة الصحيحة', html:
        '<p>كي منخفض من الجهة الداخلية، وتحت قماش رقيق في قطع الساتان. الساتان والشيفون بيحبوا بخار خفيف من بعيد، والمخمل بيتكى وهو مقلوب عشان الملمس ما يتأثرش. ولو متردد — التنظيف الجاف بيخلي القطعة زي ما استلمتيها.</p>' },
      { h: 'لو حصلت مشكلة', html:
        '<p>لو واجهتكِ مشكلة في القطعة بعد الاستلام، تواصلي معانا فورًا — تفاصيل <a href="/store/returns">سياسة الإصلاح والاسترجاع</a>. ولو عايزة تكملي العناية بنفسك وتختاري القطعة المناسبة للعناية السهلة، تصفحي <a href="/store/">كتالوج MAVI</a> — كل موديل مكتوب معاه خاماته المتاحة.</p>' },
    ],
    en: "Read the care card first: hand-wash chiffon, satin and tulle in cold water, keep velvet to dry cleaning, and store dresses on wide hangers away from sunlight. Air the dress for a couple of hours instead of washing it after every wear.",
    enFull: {"title":"Caring for Your Dress After Delivery: Washing, Storage and Ironing","description":"How to keep your occasion dress after delivery: the care card, the right way to wash each fabric, hanging and storage away from sunlight — tips from MAVI.","sections":[{"h":"First: read the care card","html":"<p>Every time you receive a piece, look at the attached care card when there is one — it states the washing and ironing suited to your exact fabric. If you chose the fabric yourself, our general advice below will serve you.</p>"},{"h":"Washing","html":"<ul><li><b>Chiffon, satin and tulle:</b> hand-wash in cold water or dry clean — the spin cycle wears out handwork and layers.</li><li><b>Crepe and cotton:</b> cold hand wash, or a gentle machine cycle.</li><li><b>Velvet:</b> dry cleaning is best so the pile keeps its feel.</li></ul><p>Whatever the fabric: remove any jewellery that touches the cloth and avoid bleach directly on it.</p>"},{"h":"Freshening and odour","html":"<p>You do not need to wash after every wear. Hanging the dress in an open space for a couple of hours is enough in most cases. If smoke or food smells have touched the fabric, dry cleaning is kinder than repeated washing.</p>"},{"h":"Hanging and storage","html":"<ul><li>Hang the dress on a wide hanger, never a tight one — the shoulder keeps its shape.</li><li>Keep it away from direct sunlight and humidity, in a dry place.</li><li>Unpack compressed garments before storing so creases do not set.</li><li>Embroidered or heavily pleated pieces: store flat on a shelf instead of long hanging.</li></ul>"},{"h":"Ironing the right way","html":"<p>Iron low from the inside, with a thin cloth over satin pieces. Satin and chiffon prefer light steam from a distance, and velvet is ironed upside down so the pile is not marked. When in doubt — dry cleaning keeps the piece as you received it.</p>"},{"h":"If something goes wrong","html":"<p>If you face a problem with the piece after delivery, contact us right away — details in the <a href=\"/store/returns\">repairs and refunds policy</a>. And if you prefer to keep caring for it yourself and want an easy-care piece next time, browse the <a href=\"/store/\">MAVI catalogue</a> — every style lists its available fabrics.</p>"}],"faq":[{"q":"Should I wash the dress after every wear?","a":"Not necessarily — two hours on a hanger in an open space is enough in most cases, and repeated washing shortens the life of the fabric."},{"q":"How do I wash satin and chiffon dresses?","a":"Cold hand wash or dry cleaning, and avoid the spin cycle and bleach."},{"q":"How do I store an occasion dress for a long time?","a":"On a wide hanger in a dry place away from sunlight, or flat on a shelf if the piece is embroidered or heavily pleated."}]},
    faq: [
      { q: 'هل أغسل الفستان بعد كل لبس؟', a: 'مش لازم — تعليق ساعتين في مكان مفتوح كافي في أغلب الحالات، والغسيل المتكرر بيقلل عمر القماش.' },
      { q: 'أنهي غسيل لفساتين الساتان والشيفون؟', a: 'غسيل يدوي بمياه باردة أو تنظيف جاف، وتجنبي الغسيل الدوّار والمبيض.' },
      { q: 'إزاي أخزّن فستان المناسبة لفترة طويلة؟', a: 'على علاقة واسعة في مكان جاف بعيد عن الشمس، أو مسطّح على رف لو القطعة مطرّزة أو بكسرات كثيرة.' },
    ],
  },
  {
    slug: 'ordering-process-timeline',
    title: 'من الطلب للاستلام: خطوات الطلب ومدة التنفيذ',
    description: 'جدول طلب فستان من MAVI بالتفصيل: تسجيل المقاسات، مراجعة الطلب، تأكيد التوصيل والعربون، مدة التنفيذ ٥–١٤ يوم عمل، والتتبع والاستلام.',
    date: '2026-12-10',
    category: 'الطلب',
    sections: [
      { h: 'الخطوات في سطر', html:
        '<p>اختاري الموديل أو ارفعي تصميمك ← سجّلي مقاساتك ← بنراجع التفاصيل وتكلفة التوصيل ← تأكيد العربون ← التنفيذ من ٥ إلى ١٤ يوم عمل ← التوصيل لكل مصر. مش أكتر من كده — والباقي علينا.</p>' },
      { h: 'بعد ما تبعتي الطلب بيحصل إيه؟', html:
        '<p>فريقنا بيراجع الطلب: التفاصيل، الخامة، اللون، والمقاسات. لو ناقص تفصيل بنرجّعكِ في نفسنا قبل ما نبدأ. وبعدين بنتأكّد تكلفة التوصيل حسب محافظتك — ده بيكون واضح ومكتوب قبل أي دفع.</p>' },
      { h: 'العربون', html:
        '<p>التفصيل ما بيبدأش قبل العربون. بتدفعي بالإنستاباي أو محفظة إلكترونية زي فودافون كاش، وبعد مراجعة تأكيد الدفع بتبدأ القطعة في التنفيذ. نسب العربون أو قيمته الثابتة بتتكتب لكِ في عرض الطلب.</p>' },
      { h: 'مدة التنفيذ', html:
        '<p>من ٥ إلى ١٤ يوم عمل حسب الموديل وتفاصيل الشغل اليدوي. القطع البسيطة أسرع، وقطع التطريز والتفاصيل اليدوية أطول — وبنقولكِ المتوقع قبل ما تأكدي. تابعي حالة الطلب من «طلباتي» في أي وقت.</p>' },
      { h: 'التوصيل والاستلام', html:
        '<p>التوصيل لكل محافظات مصر لحد باب البيت، أو نتفق على استلام في نفسنا لو كنتِ قريبة. ولو أي مشكلة في القطعة بعد الاستلام، <a href="/store/returns">سياسة الإصلاح والاسترجاع</a> بتغطّيكِ.</p>' },
      { h: 'ابدئي دلوقتي', html:
        '<p>تصفحي <a href="/store/">الكتالوج</a> واختاري موديلكِ، أو ابدئي من <a href="/store/custom-design">صفحة التصميم الخاص</a> لو معاكِ صورة في بالك.</p>' },
    ],
    en: "Pick a style or send your design, save your measurements, and we confirm delivery for your governorate before anything is paid. Sewing starts after the deposit — InstaPay or a mobile wallet — and takes 5–14 working days.",
    enFull: {"title":"From Order to Delivery: How Ordering Works and How Long It Takes","description":"The full path of ordering a dress from MAVI: recording measurements, order review, delivery and deposit confirmation, 5–14 working days of production, and delivery across Egypt.","sections":[{"h":"The steps in one line","html":"<p>Pick a style or send your design ← save your measurements ← we review the details and delivery cost ← deposit confirmed ← 5 to 14 working days of production ← delivered anywhere in Egypt. That is all — the rest is on us.</p>"},{"h":"What happens after you send the order","html":"<p>Our team reviews the order: the details, the fabric, the colour and the measurements. If something is missing we come back to you before starting. Then we confirm delivery for your governorate — it is clear and written before any payment.</p>"},{"h":"The deposit","html":"<p>Production never starts before the deposit. You pay by InstaPay or a mobile wallet such as Vodafone Cash, and once the payment confirmation is reviewed, the piece enters production. The deposit percentage or fixed amount is written in your order offer.</p>"},{"h":"Production time","html":"<p>From 5 to 14 working days depending on the style and the handwork involved. Simple pieces are faster, embroidered pieces with detail take longer — and we tell you the expectation before you confirm. Follow the status from “My orders” at any time.</p>"},{"h":"Delivery and collection","html":"<p>Delivery to every Egyptian governorate to your door, or collection arranged with us if you are close by. And if any problem appears after delivery, the <a href=\"/store/returns\">repairs and refunds policy</a> covers you.</p>"},{"h":"Start now","html":"<p>Browse the <a href=\"/store/\">catalogue</a> and pick your style, or begin from the <a href=\"/store/custom-design\">custom design page</a> with a picture you have in mind.</p>"}],"faq":[{"q":"How long does production take after the deposit?","a":"From 5 to 14 working days depending on the style and the handwork involved."},{"q":"Do you deliver to every governorate?","a":"Yes, delivery covers all of Egypt, and the cost is confirmed with you before the order is confirmed."},{"q":"Where can I follow my order?","a":"From “My orders” in your account — the production status updates at every stage."}]},
    faq: [
      { q: 'كم مدة التنفيذ بعد العربون؟', a: 'من ٥ إلى ١٤ يوم عمل حسب الموديل وتفاصيل الشغل اليدوي.' },
      { q: 'التوصيل لكل المحافظات؟', a: 'نعم، التوصيل لكل محافظات مصر، والتكلفة بتتأكد معاكِ قبل تأكيد الحجز.' },
      { q: 'أقدر أتابع طلبي فين؟', a: 'من «طلباتي» في حسابك — حالة التنفيذ بتتحدّث في كل مرحلة.' },
    ],
  },
  {
    slug: 'custom-design-from-photo',
    title: 'صورة تصميمك تبقى فستان: التصميم الخاص خطوة بخطوة',
    description: 'إزاي تحولي صورة فستان من Pinterest أو إنستجرام لقطعة مفصّلة على مقاسك: رفع الصور، اختيار اللون والخامة، المقاسات، والمراجعة — من MAVI.',
    date: '2026-12-10',
    category: 'التصميم الخاص',
    sections: [
      { h: 'عندك صورة في بالك؟ دي البداية', html:
        '<p>كتير من طلباتنا بتيجي بصورة واحدة: فستان شوفتيه على إنستجرام، أو تصميم من Pinterest، أو حتى رسمة. المهم مش إن الصورة تتطابق حرفًا — المهم نفهم القصّة والتفاصيل اللي عاجباكِ فيها وننقلها لمقاسكِ.</p>' },
      { h: 'الخطوة ١: ارفعي الصور والتفاصيل', html:
        '<p>من <a href="/store/custom-design">صفحة التصميم الخاص</a> تقدري ترفعي لحد ١٠ صور للتصميم، وتكتبي اللون والخامة والتعديلات اللي تحبيها — سواء من خامات MAVI أو قماشك الخاص. كل تفصيلة تكتبيها بتسهّل علينا وبيقلّل الرجوع في الاتصال.</p>' },
      { h: 'الخطوة ٢: المقاسات', html:
        '<p>سجّلي مقاساتك بالسنتيمتر في حسابك: الصدر والوسط والهيب والطول المطلوب أساسية، والكتف والكم والذراع اختياريين. <a href="/store/custom-design">فيديو دقيقتين</a> بيوريكِ الطريقة الصحيحة.</p>' },
      { h: 'الخطوة ٣: المراجعة والسعر', html:
        '<p>بنراجع التصميم ونرجّعكِ بالتفاصيل: التعديلات المقترحة، الخامة الأنسب للقصّة، تكلفة التوصيل لمحافظتك، وعرض السعر مع العربون. ما بتتدفعش حاجة قبل ما توافقي على التفاصيل.</p>' },
      { h: 'الخطوة ٤: التنفيذ', html:
        '<p>بعد تأكيد العربون يبدأ التنفيذ من ٥ إلى ١٤ يوم عمل، وتوصلك القطعة لكل محافظات مصر. ولو أول تفصيل ليكِ، ابدئي بتصميم بسيط — والنتيجة المشبعة بتخليكِ تعملي اللي في بالك بعدين بثقة. وممكن كمان تتصفحي <a href="/store/">كتالوج MAVI</a> الأول — أحيانًا الموديل الموجود هو أسرع طريق لصورتك.</p>' },
    ],
    en: "A picture from Pinterest or Instagram is all we need to start. Send up to ten photos with your colour and fabric choices, save your measurements, and we agree every detail and the price with you before the deposit.",
    enFull: {"title":"From Picture to Dress: Custom Design Step by Step","description":"How a dress picture from Pinterest or Instagram becomes a piece cut to your measurements: sending photos, choosing colour and fabric, measurements and review — with MAVI.","sections":[{"h":"Have a picture in mind? That is the start","html":"<p>A lot of our orders arrive as a single picture: a dress you saw on Instagram, a design from Pinterest, or even a sketch. The point is not to copy it exactly — it is to understand the cut and the details you love in it, and bring them to your measurements.</p>"},{"h":"Step 1: send the photos and the details","html":"<p>From the <a href=\"/store/custom-design\">custom design page</a> you can upload up to ten pictures of the design and write the colour, the fabric and the changes you want — from MAVI fabrics or your own cloth. Every detail you write makes the review faster and reduces back-and-forth.</p>"},{"h":"Step 2: your measurements","html":"<p>Save your measurements in centimetres in your account: bust, waist, hip and desired length are essential, shoulder, sleeve and arm are optional. The <a href=\"/store/custom-design\">two-minute video</a> shows the right way.</p>"},{"h":"Step 3: review and price","html":"<p>We review the design and come back to you with the details: suggested changes, the fabric that suits the cut, delivery for your governorate, and the offer with the deposit. Nothing is paid before you agree on everything.</p>"},{"h":"Step 4: production","html":"<p>After the deposit is confirmed, production takes 5 to 14 working days and the piece is delivered anywhere in Egypt. If it is your first custom order, start simple — a result you love makes the next one easier. You can also browse the <a href=\"/store/\">MAVI catalogue</a> first — sometimes an existing style is the fastest path to your picture.</p>"}],"faq":[{"q":"Does the picture have to be the exact dress?","a":"No — the picture is a reference for the cut and the details, and we can change elements to suit your taste and measurements."},{"q":"How many pictures can I send?","a":"Up to ten pictures for one design on the custom design page."},{"q":"Can I use my own fabric?","a":"Yes, you can share your fabric and we make sure together that it suits the cut before production."}]},
    faq: [
      { q: 'هل لازم الصورة تبقى فستان بالظبط؟', a: 'لا — الصورة مرجع للقصّة والتفاصيل، ونقدر نعدّل عناصرها عشان تناسب ذوقك ومقاسك.' },
      { q: 'كم صورة أقدر أرفع؟', a: 'حتى ١٠ صور للتصميم الواحد في صفحة التصميم الخاص.' },
      { q: 'هل أقدر أستخدم قماشي الخاص؟', a: 'نعم، تقدري تشاركي قماشك ونتأكد معًا إنه مناسب للقصّة قبل التنفيذ.' },
    ],
  },
  {
    slug: 'winter-occasion-dresses',
    title: 'فساتين مناسبات الشتاء: اختيار القماش والقصّة',
    description: 'إزاي تختاري فستان مناسبة شتوي: القماش المناسب للدفء، القصّات اللي بتستحمل الطبقات، الألوان، والتفاصيل العملية من الطلب للاستلام — دليل MAVI.',
    date: '2026-12-10',
    category: 'الموسم',
    sections: [
      { h: 'الشتاء بيغيّر أولوياتك', html:
        '<p>فستان المناسبة الشتوي مش نفس فستان الصيف. محتاج قامه وثبات، وقماش يدفي من غير طبقات كتير تخلي الحركة تقيلة — وبنفس الوقت قصّة تبان نضيفة في الصور واللقاءات.</p>' },
      { h: 'القماش الأول', html:
        '<ul><li><b>المخمل:</b> أول اختيار للشتاء — دفء، قوام، وثبات بيخلي القصّة الواسعة تبان مرتبة.</li><li><b>الكريب التقيل:</b> عملي، سهل العناية، وبيثبت شكله.</li><li><b>الساتان بطبقات:</b> لو المناسبة مسائية والمكان مدفّأ — لمعة ودفء مع بعض.</li></ul><p>التفاصيل الكاملة لكل قماش في <a href="/store/blog/dress-fabrics-guide">دليل أنواع قماش الفساتين</a>.</p>' },
      { h: 'القصّات اللي بتستحمل الطبقات', html:
        '<p>القصّة A-Line والقصّات الكبيرة بتستحمل طبقات تحتية بتضيف دفء من غير ما تبان زيادة. الكم الطويل بيخلي الطبقات أخف، والستايل المطرّز بيضيف فخامة بدون قطع إضافية. ولو عايزة طبقات تول — اختاري القصّة اللي مصمّمة لها من البداية.</p>' },
      { h: 'الألوان والتفاصيل', html:
        '<p>ألوان الشتاء الغامقة (كحلي، أسود، أخضر غامق) بتستحمل اللمعان الإضافي في المناسبات، واللون الفاتح بيطلع أجمل تحت إضاءة الصالة. والتطريز أو الكسرات بتعمل فخامة بدون إكسسوارات كتير.</p>' },
      { h: 'التيمينج مهم في الشتاء', html:
        '<p>مواعيد الشتاء مزدحمة — أعياد وخطوبات ومناسبات. ابدئي الطلب بدري: من ٥ إلى ١٤ يوم عمل بعد العربون، وبتكون هادية وموعدك مضمون. تفاصيل الطلب في <a href="/store/blog/ordering-process-timeline">خطوات الطلب والمدة</a>، والمقاسات في <a href="/store/blog/measurements-at-home">دليل المقاسات</a>.</p>' },
      { h: 'ابدئي من هنا', html:
        '<p>تصفحي <a href="/store/">كتالوج MAVI</a> واختاري موديل شتوي، أو ابدئي <a href="/store/custom-design">تصميمك الخاص</a> بصورة في بالك.</p>' },
    ],
    en: "For winter events, velvet comes first for warmth and structure, then heavy crepe, then layered satin for indoor evenings. Order early — the winter season is busy and production takes 5–14 working days.",
    enFull: {"title":"Winter Occasion Dresses: Choosing the Fabric and the Cut","description":"How to choose a winter occasion dress: the fabric that gives warmth, cuts that carry layers, colours, and the practical path from ordering to delivery — a MAVI guide.","sections":[{"h":"Winter changes your priorities","html":"<p>A winter occasion dress is not a summer dress. It needs body and stability, a fabric that warms without piling layers that make movement heavy — and at the same time a cut that looks clean in photos and gatherings.</p>"},{"h":"Fabric first","html":"<ul><li><b>Velvet:</b> the first choice for winter — warmth, body and a stability that keeps wide cuts looking neat.</li><li><b>Heavy crepe:</b> practical, easy to care for, and holds its shape.</li><li><b>Layered satin:</b> for evening events in heated venues — sheen and warmth together.</li></ul><p>The full details of each fabric are in the <a href=\"/store/blog/dress-fabrics-guide\">dress fabrics guide</a>.</p>"},{"h":"Cuts that carry layers","html":"<p>The A-line and wide cuts carry underlayers that add warmth without looking bulky. Long sleeves keep the layers lighter, and an embroidered style adds richness without extra pieces. If you want tulle layers, choose a cut designed for them from the start.</p>"},{"h":"Colours and details","html":"<p>Dark winter colours (navy, black, deep green) carry extra sheen at occasions, and lighter colours look beautiful under hall lighting. Embroidery or pleats give richness without many accessories.</p>"},{"h":"Timing matters in winter","html":"<p>Winter dates are crowded — holidays, engagements and events. Order early: 5 to 14 working days after the deposit keeps you calm and your date safe. Ordering details in <a href=\"/store/blog/ordering-process-timeline\">how ordering works</a>, and measurements in the <a href=\"/store/blog/measurements-at-home\">measurement guide</a>.</p>"},{"h":"Start here","html":"<p>Browse the <a href=\"/store/\">MAVI catalogue</a> and pick a winter style, or start <a href=\"/store/custom-design\">your own design</a> from a picture you love.</p>"}],"faq":[{"q":"Which fabric suits a winter event best?","a":"Velvet first for warmth and body, then heavy crepe, then layered satin for indoor evenings."},{"q":"Can I add underlayers for warmth?","a":"Yes — A-line cuts and long sleeves carry underlayers most gracefully."},{"q":"When should I order a winter dress?","a":"Early — winter dates are crowded, and production takes 5 to 14 working days after the deposit."}]},
    faq: [
      { q: 'إيه أنسب قماش لمناسبة شتوي؟', a: 'المخمل أولاً للدفء والقوام، ثم الكريب التقيل، والساتان بطبقات للمسائيات.' },
      { q: 'هل أقدر أضيف طبقات تحتية للدفء؟', a: 'نعم — والقصّات A-Line والكم الطويل أكتر قصّات بتستحمل الطبقات بنعومة.' },
      { q: 'متى أطلب فستان الشتاء؟', a: 'ابدئي بدري لأن مواعيد الشتاء مزدحمة — التنفيذ من ٥ إلى ١٤ يوم عمل بعد العربون.' },
    ],
  },
  {
    slug: 'winter-two-piece-sets',
    title: 'سيت قطعتين شتوي على مقاسك: الخامات والمقاسات والأسعار',
    description: 'دليل عملي لسيت القطعتين الشتوي من MAVI: موديلات الكتالوج بأسعار تبدأ من 850 جنيهًا، خامات الريب تريكوه والقطيفة، مقاساتك بالسنتيمتر، وتوصيل لكل محافظات مصر.',
    date: '2026-12-13',
    category: 'الموديلات',
    sections: [
      { h: 'القطعتين: جيبة وبلوزة أو دريس وبلوزة', html:
        '<p>السيت القطعتين من أكتر اختيارات الشتاء راحة: قطعتين متناسقات بلون وقماش واحد، بتلبسوا مع بعض أو لوحدك. وكل سيت عند MAVI بيتفصّل على مقاسك — تختاري الموديل واللون من الكتالوج، وناخذ مقاساتك ونوصلك لكل محافظات مصر.</p>' },
      { h: 'موديلات القطعتين في كتالوج MAVI', html:
        '<ul><li><b>Warm set — جيبة وبلوزة:</b> 850 جنيهًا قبل التوصيل، ريب تريكوه مستورد، تنفيذ حوالي ٧ أيام عمل، متوفر بالكحلي — <a href="/store/product/DRESS10">شوفي الموديل</a></li><li><b>Warm set — دريس وبلوزة:</b> 1,300 جنيه، ريب تريكوه مستورد، حوالي ١٤ يوم عمل، ألوان هافان وكحلي وأسود — <a href="/store/product/DRESS11">شوفي الموديل</a></li><li><b>سوت لين — جيبة وبلوزة:</b> 1,075 جنيه، قطيفة مضلع قطن، حوالي ١٤ يوم عمل، ألوان كحلي ونبيتي وبيج وأخضر ملكي — <a href="/store/product/DRESS25">شوفي الموديل</a></li><li><b>سوت بيسان — جيبة وبلوزة بفيونكة:</b> 1,025 جنيه، قطيفة مضلع قطن، حوالي ١٤ يوم عمل — <a href="/store/product/DRESS5">شوفي الموديل</a></li><li><b>ايلين — فستان وجاكيت كت:</b> 1,025 جنيه، حوالي ١٤ يوم عمل — <a href="/store/product/DRESS21">شوفي الموديل</a></li></ul>' },
      { h: 'الخامات: ريب تريكوه وقطيفة مضلع قطن', html:
        '<p>موديلات القطعتين الشتوية تجيلك بخامة الريب تريكوه المستورد أو القطيفة مضلع القطن — أسماء الخامات زي ما هي مكتوبة في صفحته لكل موديل، ومعاه ألوانه المتاحة. تفاصيل كل قماش ومتى يناسبك في <a href="/store/blog/dress-fabrics-guide">دليل أقمشة الفساتين</a>.</p>' },
      { h: 'المقاس: بالسنتيمتر مرة واحدة', html:
        '<p>المقاسات بتتسجّل في حسابك بالسنتيمتر: الصدر والوسط والهيب والطول المطلوب أساسية، والكتف والكم والذراع مفيدين جنبهم. أول مرة تفصلي؟ <a href="/store/blog/measurements-at-home">دليل أخذ المقاسات في البيت</a> بيوريكِ الطريقة بالفيديو خطوة بخطوة.</p>' },
      { h: 'الطلب والاستلام', html:
        '<p>بنراجع طلبك ونأكّد تكلفة التوصيل لمحافظتك قبل أي دفع، والعربون بيتودع عبر إنستا باي أو محفظة إلكترونية زي فودافون كاش — والتنفيذ بيبدأ بعد مراجعة الإيصال. المدة من ٥ إلى ١٤ يوم عمل حسب الموديل، والتوصيل لكل محافظات مصر. الخطوات كاملة في <a href="/store/blog/ordering-process-timeline">دليل الطلب والمدة الزمنية</a>.</p>' },
      { h: 'ابدئي من هنا', html:
        '<p>تصفحي <a href="/store/">كتالوج MAVI</a> واختاري سيتك، أو ابدئي من <a href="/store/custom-design">صفحة التصميم الخاص</a> بصورة تصميمك — بنراجع كل تفصيلة معاكِ قبل ما نبدأ التنفيذ.</p>' },
    ],
    en: "Two-piece winter sets at MAVI are cut to your own measurements: rib tricot and cotton rib, prices from 850 EGP before delivery, 5 to 14 working days after the deposit, delivered to every Egyptian governorate.",
    enFull: {"title":"Winter Two-Piece Sets Made to Measure: Fabrics, Fit and Prices","description":"A practical guide to MAVI two-piece winter sets: the models and prices in the catalogue, rib tricot and cotton rib fabrics, your measurements in centimetres, and how ordering works — 5 to 14 working days, delivery across Egypt.","sections":[{"h":"Two pieces: skirt and blouse, or dress and blouse","html":"<p>The two-piece set is one of the most comfortable winter choices: two matching pieces in one colour and fabric, worn together or apart. Every MAVI set is cut to your measurements — pick the style and colour from the <a href=\"/store/\">catalogue</a>, we take your measurements and deliver to every Egyptian governorate.</p>"},{"h":"The set models in the MAVI catalogue","html":"<ul><li><b>Warm set — skirt and blouse:</b> 850 EGP before delivery, imported rib tricot, about 7 working days, in navy — <a href=\"/store/product/DRESS10\">view the style</a></li><li><b>Warm set — dress and blouse:</b> 1,300 EGP, imported rib tricot, about 14 working days, in fog, navy and black — <a href=\"/store/product/DRESS11\">view the style</a></li><li><b>Leen set — skirt and blouse:</b> 1,075 EGP, cotton rib velvet, about 14 working days, in navy, burgundy, beige and royal green — <a href=\"/store/product/DRESS25\">view the style</a></li><li><b>Besant set — skirt and blouse with a bow:</b> 1,025 EGP, cotton rib velvet, about 14 working days — <a href=\"/store/product/DRESS5\">view the style</a></li><li><b>Eileen — dress and knit jacket:</b> 1,025 EGP, about 14 working days — <a href=\"/store/product/DRESS21\">view the style</a></li></ul>"},{"h":"The fabrics: rib tricot and cotton rib velvet","html":"<p>The winter set models come in imported rib tricot or cotton rib velvet — the fabric names are written exactly as they appear on each style's page, together with its available colours. Every fabric and where it fits is in the <a href=\"/store/blog/dress-fabrics-guide\">dress fabrics guide</a>.</p>"},{"h":"Your measurements, in centimetres, once","html":"<p>Your measurements are saved in your account in centimetres: bust, waist, hip and desired length are essential, with shoulder, sleeve and arm alongside them. First time? The <a href=\"/store/blog/measurements-at-home\">guide to measuring at home</a> shows the way step by step on video.</p>"},{"h":"Ordering and delivery","html":"<p>We review your order and confirm the delivery fee for your governorate before anything is paid, and the deposit goes by InstaPay or a mobile wallet such as Vodafone Cash — production starts once the receipt is reviewed. Takes 5 to 14 working days depending on the style, delivered to every Egyptian governorate. The full steps are in the <a href=\"/store/blog/ordering-process-timeline\">ordering and timeline guide</a>.</p>"},{"h":"Start here","html":"<p>Browse the <a href=\"/store/\">MAVI catalogue</a> and pick your set, or begin from the <a href=\"/store/custom-design\">custom design page</a> with a picture you love — every detail is reviewed with you before production starts.</p>"}],"faq":[{"q":"How long does a set take to make?","a":"5 to 14 working days after the deposit is confirmed — the Warm set skirt and blouse takes about 7 days, the others about 14 depending on the detail."},{"q":"Is delivery available across all of Egypt?","a":"Yes — delivery covers every Egyptian governorate, and the fee for your governorate is confirmed before the deposit is paid."},{"q":"Can I change the colour or send my own design?","a":"Yes — every style lists its available colours on its page, and you can upload up to 10 pictures of your own design from the custom design page."}]},
    faq: [
      { q: 'كم بتاخد مدة تنفيذ السيت؟', a: 'من ٥ إلى ١٤ يوم عمل بعد تأكيد العربون — Warm set جيبة وبلوزة حوالي ٧ أيام، والباقي حوالي ١٤ يوم حسب تفاصيل التنفيذ.' },
      { q: 'التوصيل لكل محافظات مصر؟', a: 'أيوه — التوصيل لكل المحافظات، وتكلفة التوصيل لمحافظتك بتتأكد قبل دفع العربون.' },
      { q: 'أقدر أغيّر اللون أو أبعت تصميم خاص؟', a: 'أكيد — كل موديل بألوانه المذكورة في صفحته، ولو معاكِ تصميم تقدري ترفعي لحد ١٠ صور من صفحة التصميم الخاص.' },
    ],
  },
  {
    slug: 'measurement-mistakes',
    title: 'أخطاء شائعة في أخذ المقاسات: احذريها قبل ما تطلبي الفستان',
    description: 'أشهر أخطاء أخذ المقاسات بالسنتيمتر — الملابس السميكة، شد المتر، الطول من الرقبة ومقاسات الحروف — مع الطريقة الصح وقائمة تحقق قبل الطلب.',
    date: '2026-12-15',
    category: 'المقاسات',
    sections: [
      { h: 'ليه غلط المقاس بيدّي فستان غلط؟', html:
        '<p>الفستان على المقاس بيتبني على الأرقام اللي تبعتيها — يعني أي غلط بسيط في القياس بيتكرّر في القصّة نفسها: رقم أصغر بيدّي فستان ضيّق، ورقم أكبر بيدّي فستان واسع ومهدّر. والخبر الحلو إن الأخطاء دي كلها بتتعدّل في دقيقتين لو عرفتيها — والدليل ده بيعدي على أشهر خمسة منها واحدة واحدة مع الطريقة الصح. ولو محتاجة الأساسيات الأول، <a href="/store/blog/measurements-at-home">دليل أخذ المقاسات في البيت</a> بيوريكِ كل خطوة بالفيديو.</p>' },
      { h: 'الخطأ ١: قياس فوق ملابس سميكة', html:
        '<p>جاكيت أو كنزة سميك بزوّد أرقامك من غير ما تحسّي — والفرق بيبان بعد كده في صدر وهيب ضيّقين. <b>الصح:</b> قيسي فوق ملابس خفيفة أو على الجسم مباشرة، وسيبي المتر مرتخي على الجسم مش مدفوع فيه.</p>' },
      { h: 'الخطأ ٢: شد المتر وسحب النفس', html:
        '<p>شد المتر بقوة بيقرا أصغر من حجمك الحقيقي، وسحب النفس وقت قياس الوسط بيغيّر الرقم لحظة القياس. <b>الصح:</b> المتر مرتخي، وأنفاسكِ عادية — من غير شد البطن ولا سحبه. نفس القاعدة على الصدر والهيب.</p>' },
      { h: 'الخطأ ٣: قياس الطول من الرقبة أو بدون حذاء', html:
        '<p>الطول المقاس من الرقبة بيدّي فستان أطول من المطلوب، والطول من غير حذاء بيخليه أقصر أول ما تلبسيه. <b>الصح:</b> الطول من أعلى الكتف لحد الطول اللي تحبيه — وأنتِ لابسة الحذاء اللي هتلبسيه مع الفستان.</p>' },
      { h: 'الخطأ ٤: الثقة على مقاسات الحروف أو فستان قديم', html:
        '<p>مقاسات الحروف زي «M» و«L» بتختلف من ماركة لماركة، ومقاسات فستان قديم بتسجّل أرقام لجسمك من زمان. <b>الصح:</b> الأرقام بالسنتيمتر هي الوحيدة اللي بتوصّل — وحدّثيها في حسابك لو اتغيّر وزنك من آخر مرة.</p>' },
      { h: 'الخطأ ٥: المتر مايل في الصدر والهيب', html:
        '<p>لو المتر مايل لفوق أو لتحت حوالين أوسع نقطة، الرقم بيطلع مشوّه والقصّة بتبان مش مظبوطة. <b>الصح:</b> خلّي المتر أفقي ومستوى الأرض، وشوفي نفسكِ في المرآة من جانبكِ قبل ما تثبتي الرقم.</p>' },
      { h: 'قائمة تحقق قبل ما تبعتي المقاسات', html:
        '<ul><li>فوق ملابس خفيفة — مش جاكيت ولا كنزة سميك.</li><li>المتر مرتخي ومستوي على الأرض — مش مدفوع ولا مايل.</li><li>أنفاسكِ عادية — مش ساحبة النفس.</li><li>الطول من الكتف وأنتِ لابسة الحذاء المناسب.</li><li>أرقام بالسنتيمتر ومسجّلة في حسابك — مش حروف ولا أرقام قديمة.</li></ul><p>لو راجعتِ النقاط الخمسة دي قبل الإرسال، مقاساتك هتوصلنا مضبوطة من أول مرة. والخطوة الجاية: تصفحي <a href="/store/">كتالوج MAVI</a> واختاري موديلكِ — ولو معاكِ تصميم في بالك، <a href="/store/custom-design">صفحة التصميم الخاص</a> بتستقبل صوركِ ومعاها مقاساتكِ.</p>' },
    ],
    en: "Common measurement mistakes — measuring over thick clothing, pulling the tape tight, measuring length from the neck, or trusting letter sizes — each with the correct method, plus a checklist to run before you send your numbers. Centimetres, saved once in your account.",
    enFull: {"title":"Common Measurement Mistakes: Avoid Them Before You Order","description":"The five most common measurement mistakes at home — thick clothing, a pulled tape, length from the neck, letter sizes and a tilted tape — each with the correct method and a checklist before you order.","sections":[{"h":"Why a wrong measurement makes a wrong dress","html":"<p>The dress is built on the numbers you send, so any small error is repeated in the cut itself: a smaller number gives a tight dress, a larger one gives a loose, wasted one. The good news is every mistake here takes two minutes to fix — this guide walks through the five most common ones with the correct method. For the basics first, the <a href=\"/store/blog/measurements-at-home\">at-home measurement guide</a> shows every step on video.</p>"},{"h":"Mistake 1: measuring over thick clothing","html":"<p>A jacket or a thick knit inflates your numbers without you noticing — and the difference shows later as a tight bust and hip. <b>Correct:</b> measure over light clothing or directly on the body, and let the tape sit relaxed against you rather than pressed in.</p>"},{"h":"Mistake 2: pulling the tape and holding your breath","html":"<p>Pulling the tape hard reads smaller than your real size, and holding your breath while measuring the waist changes the number at that instant. <b>Correct:</b> tape relaxed, breathing normally — no sucking in or pushing out. The same rule applies to bust and hip.</p>"},{"h":"Mistake 3: measuring length from the neck or without shoes","html":"<p>Length measured from the neck gives a longer dress than you asked for, and length without shoes gives a shorter one the moment you wear them. <b>Correct:</b> from the top of the shoulder to the length you want — wearing the shoes you will actually wear with the dress.</p>"},{"h":"Mistake 4: trusting letter sizes or an old dress","html":"<p>Letter sizes like “M” and “L” differ between brands, and measurements copied from an old dress record numbers your body had before. <b>Correct:</b> centimetres are the only numbers that carry — update them in your account if your weight changed since the last time.</p>"},{"h":"Mistake 5: a tilted tape around bust and hip","html":"<p>If the tape tilts up or down around the fullest part, the reading comes out distorted and the cut looks off. <b>Correct:</b> keep the tape horizontal and level with the floor, and check yourself in the mirror from the side before you fix the number.</p>"},{"h":"Checklist before you send your numbers","html":"<ul><li>Over light clothing — no jacket or thick knit.</li><li>Tape relaxed and level — never pulled or tilted.</li><li>Breathing normally — not holding your breath.</li><li>Length from the shoulder, wearing the right shoes.</li><li>Numbers in centimetres, saved in your account — not letters, not old numbers.</li></ul><p>If you run through those five before sending, your measurements reach us right the first time. The next step: browse the <a href=\"/store/\">MAVI catalogue</a> and pick your style — or, if you have a design in mind, the <a href=\"/store/custom-design\">custom design page</a> takes your pictures together with your measurements.</p>"}],"faq":[{"q":"How do I know my measurements are right before ordering?","a":"Run the checklist: light clothing, the tape relaxed and level, breathing normally, length from the shoulder with your shoes on, and fresh centimetres saved in your account."},{"q":"What if I send wrong measurements before production starts?","a":"Send the corrected numbers right away — we review every detail with you before the deposit is agreed, and production only begins once you confirm your measurements."},{"q":"Does the measurement video cover the correct method?","a":"Yes — the two-minute video on the custom design page shows all seven measurements with a tape, one-handed in front of a mirror."}]},
    faq: [
      { q: 'إزاي أتأكد إن مقاساتي مظبوطة قبل الطلب؟', a: 'راجعي قائمة التحقق: ملابس خفيفة، المتر مرتخي ومستوي، أنفاس عادية، الطول من الكتف بالحذاء، والأرقام بالسنتيمتر محدّثة في حسابك.' },
      { q: 'لو بعت مقاسات غلط قبل ما يبدأ التنفيذ؟', a: 'ابعتي الأرقام الجديدة فورًا — بنراجع كل تفصيلة معاكِ قبل الاتفاق على العربون، والتنفيذ ما بيبدأش غير بعد ما تأكدي مقاساتك.' },
      { q: 'هل فيديو المقاسات بيغطي الطريقة الصح؟', a: 'أيوه — فيديو دقيقتين في صفحة التصميم الخاص بيوريكِ أخد المقاسات السبعة بالمازورة يد واحدة على المرآة.' },
    ],
  },
];

module.exports = { POSTS };
