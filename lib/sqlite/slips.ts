import {
  CLAIM_KINDS,
  JOB_KINDS,
  OUTPUT,
  OUTPUT_NAMES,
} from "@handijitcom/engine-specialty-retail";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import { POS_TEXTS } from "@handijitcom/domain-pos";

import { serialsOf } from "./claims";
import type { Claims } from "./claims";
import { refuse } from "./kit";
import { said } from "./goods";
import * as SOURCES from "./sources";
import type { RetailWorld, StoredRow } from "./world";

type Paper = TemplateDefinition["paper"];

/** An amount stands on one line; words, however long, break inside the paper. */
const row = (label: string, value: string): string =>
  `<tr><td>${label}</td><td ${value.endsWith("| money}}") ? 'class="num"' : 'style="overflow-wrap: anywhere"'}>${value}</td></tr>`;
const rowIf = (field: string, label: string, value = field): string =>
  `{{#if ${field}}}${row(label, `{{${value}}}`)}{{/if}}`;
const facts = (...rows: readonly string[]): string =>
  `<table class="hd-table"><tbody>${rows.join("")}</tbody></table>`;
const signs = (...titles: readonly string[]): string =>
  `<div class="hd-signs">${titles
    .map((title) => `<div><span class="hd-sign__title">${title}</span></div>`)
    .join("")}</div>`;

/** A slip in the customer's hand is no fiscal document: it says so in the sale slip's own words. */
const NOT_FISCAL = `<p class="hd-note">${POS_TEXTS.print.notice}</p>`;

/**
 * What was paid for the paper's own work and what is left of it. The customer's other debts are on
 * the account statement only.
 */
const OWN_MONEY = `{{#if money}}
<table class="hd-totals">
{{#if money.paid}}<tr><td>Ödenen</td><td class="num">{{money.paid | money}}</td></tr>{{/if}}
{{#if money.left}}<tr><td>Kalan</td><td class="num">{{money.left | money}}</td></tr>{{/if}}
</table>
{{/if}}`;

/** Tamir ve emanet fişi: what was left and at what weight; at the end, what was taken back. */
const JOB_SOURCE = `{{> letterhead}}
{{#if stamp}}<p class="hd-note"><strong>{{stamp}}</strong></p>{{/if}}
${facts(
  row("Fiş no", "{{number}}"),
  row("Tarih", "{{day | day}}"),
  row("Müşteri", "{{customer}}"),
  rowIf("phone", "Telefon", "phone | phone"),
  row("Ürün", "{{piece}}"),
  rowIf("condition", "Taş ve durumu"),
  rowIf("wanted", "İstenen işlem"),
  row("Kabul gramı", "{{intake}}"),
  rowIf("delivered", "Teslim gramı"),
  rowIf("fee", "Ücret (KDV dahil)", "fee | money")
)}
{{#if delivered}}<p>Ürünü yazılı gramla teslim aldım.</p>
${signs("Teslim alan (ad, imza)")}
${OWN_MONEY}{{/if}}{{#if waiting}}<p>Ürün, yazılı gram, taş ve durumla {{kind}} için teslim alınmıştır.{{#if fee}} Tahmini bedel {{fee | money}}; aşılacaksa önce size sorulur.{{/if}}{{#if dueOn}} Teslim günü {{dueOn | day}}.{{/if}} Ürünü alırken bu fişi getiriniz; fişi kaybederseniz kimliğinizle başvurunuz.</p>
${signs("Teslim eden", "Teslim alan")}{{/if}}
{{#if fee}}{{> payment}}{{/if}}
${NOT_FISCAL}
{{> footer}}`;

/** What was paid for a paper's own work and what is left of it (`OWN_MONEY`). */
const ownMoney = (
  whole: number,
  left: number
): { readonly paid: number; readonly left: number } => ({
  paid: whole - left,
  left,
});

/** Reçete arkası satış dökümü. */
const CLAIM_SOURCE = `{{> letterhead}}
{{#if stamp}}<p class="hd-note"><strong>{{stamp}}</strong></p>{{/if}}
${facts(
  row("Reçete tarihi", "{{claimOn | day}}"),
  row("Hasta", "{{patient}}"),
  row("Kurum", "{{institution}}"),
  row("Reçete türü", "{{kind}}"),
  rowIf("externalRef", "E-reçete no"),
  row("Takip no", "{{authNo}}"),
  row("Grup ve sıra", "{{place}}"),
  rowIf("prescriber", "Hekim"),
  rowIf("facility", "Sağlık tesisi")
)}
<table class="hd-table">
<thead><tr><th>İlaç</th><th class="num">Miktar</th><th class="num">Tutar</th><th class="num">Hasta</th><th class="num">Kurum</th></tr></thead>
<tbody>
{{#each lines as line}}<tr><td>{{line.name}}{{#if line.detail}}<br>{{line.detail}}{{/if}}</td><td class="num">{{line.quantity}}</td>${["retail", "patient", "institution"].map((part) => `<td class="num">{{#if line.isPriced}}{{line.${part} | amount}}{{else}}–{{/if}}</td>`).join("")}</tr>
{{/each}}</tbody>
</table>
{{#if isPriced}}<table class="hd-totals">
${row("Hasta payı", "{{patientShare | money}}")}
${rowIf("priceDifference", "İçinde fiyat farkı", "priceDifference | money")}
${rowIf("examFee", "Muayene payı", "examFee | money")}
${row("Kurum payı", "{{institutionShare | money}}")}
</table>{{else}}<p class="hd-note">Tutarlar henüz hesaplanmadı.</p>{{/if}}
${signs("İlacı teslim alan")}
{{> footer}}`;

/** Dönem icmali ve teslim tutanağı. */
const PERIOD_SOURCE = `{{> letterhead}}
<div class="hd-section">01 · REÇETELER</div>
<table class="hd-table">
<thead><tr><th>Sıra</th><th>Tarih</th><th>Hasta</th><th>Takip no</th><th class="num">Tutar</th><th class="num">Hasta</th><th class="num">Kurum</th></tr></thead>
<tbody>
{{#each claims as claim}}<tr><td>{{claim.seq}}</td><td>{{claim.day | day}}</td><td>{{claim.patient}}</td><td>{{claim.authNo}}</td><td class="num">{{claim.total | amount}}</td><td class="num">{{claim.patientShare | amount}}</td><td class="num">{{claim.institutionShare | amount}}</td></tr>
{{/each}}</tbody>
</table>
<table class="hd-totals">
${row("Reçete toplamı", "{{total | money}}")}
${rowIf("patientShare", "Hasta payı", "patientShare | money")}
${rowIf("examFees", "Muayene payı", "examFees | money")}
${row("Kurumdan alacak", "{{owed | money}}")}
</table>
<p>Dönem {{period}}: {{count}} reçete, toplam {{total | money}}, ekleriyle teslim edilmiştir.</p>
${signs("Teslim eden (ad, imza)", "Teslim alan (ad, tarih, imza)")}
{{> footer}}`;

/** Emanet ilaç fişi: a paid medicine still to be given. */
const DEPOSIT_SOURCE = `{{> letterhead}}
${facts(
  row("Tarih", "{{day | day}}"),
  row("Hasta", "{{customer}}"),
  row("İlaç", "{{product}}"),
  row("Miktar", "{{quantity}}"),
  rowIf("note", "Not")
)}
<p>Yukarıdaki ilaç {{quantity}} eksik verilmiştir; geldiğinde bu fişle teslim edilir. Teslim edilemezse ödenen bedel iade edilir.</p>
${signs("Teslim eden", "Teslim alan")}
${NOT_FISCAL}
{{> footer}}`;

/** Aydınlatma metni (6698 md. 10): the rights are the law's, the rest is the shop's own work. */
const PRIVACY_SOURCE = `{{> letterhead}}
<p><strong>Veri sorumlusu:</strong> {{controller}}, {{company.address}}{{#if company.phone}}, {{company.phone | phone}}{{/if}}</p>
<p><strong>Hangi verileriniz:</strong> {{data}}</p>
<p><strong>Neden ve hangi hukuki sebeple:</strong> {{purpose}}</p>
<p><strong>Nasıl topluyoruz:</strong> İşlem sırasında sizden sözlü ve yazılı olarak alıp bilgisayarımıza kaydederiz.</p>
<p><strong>Kimlerle, neden paylaşıyoruz:</strong> {{receivers}}</p>
<p><strong>Haklarınız (6698 sayılı Kanun, madde 11):</strong> Bize başvurarak;</p>
<ul>
<li>verinizin işlenip işlenmediğini öğrenebilir, işlenmişse bilgi isteyebilirsiniz,</li>
<li>neden işlendiğini ve amacına uygun kullanılıp kullanılmadığını öğrenebilirsiniz,</li>
<li>yurt içinde ya da yurt dışında kimlere aktarıldığını öğrenebilirsiniz,</li>
<li>eksik ya da yanlış verinin düzeltilmesini isteyebilirsiniz,</li>
<li>kanundaki koşullar oluşmuşsa silinmesini ya da yok edilmesini isteyebilirsiniz,</li>
<li>düzeltme ve silmenin, verinin aktarıldığı kişilere bildirilmesini isteyebilirsiniz,</li>
<li>yalnız otomatik sistemlerle yapılan bir inceleme sonucunda aleyhinize çıkan sonuca itiraz edebilirsiniz,</li>
<li>kanuna aykırı işleme yüzünden zarar gördüyseniz zararınızın giderilmesini isteyebilirsiniz.</li>
</ul>
<p>Başvurunuzu yukarıdaki adrese yazılı olarak yapabilirsiniz.</p>
<p>Bu metni okudum, bilgilendirildim.</p>
${facts(row("Ad soyad", "{{customer}}"), row("Tarih", "{{day | day}}"))}
${signs("İmza")}
{{> footer}}`;

const SHOP_PRIVACY = {
  data: "Kimliğiniz, iletişim bilginiz, aldığınız, sattığınız ya da bıraktığınız ürün, ödeme ve borç kaydınız.",
  purpose:
    "Satışı ve emaneti yürütmek (6698 sayılı Kanun md. 5/2-c), belge düzenlemek (md. 5/2-ç) ve alacağı izlemek (md. 5/2-e) için.",
  receivers:
    "Vergi yükümlülüğü için Gelir İdaresi Başkanlığı ve mali müşavirimizle.",
};
const PHARMACY_PRIVACY = {
  data: "Kimliğiniz, iletişim bilginiz, reçete, rapor ve ilaç bilginiz, ödeme ve borç kaydınız.",
  purpose:
    "Satışı yürütmek (6698 sayılı Kanun md. 5/2-c), belge düzenlemek (md. 5/2-ç) ve alacağı izlemek (md. 5/2-e) için. Reçete ve ilaç bilginiz, eczacının sır saklama yükümlülüğüyle sağlık hizmeti için işlenir (md. 6/3-e).",
  receivers:
    "Reçete bedeli için geri ödeme kurumuyla; vergi yükümlülüğü için Gelir İdaresi Başkanlığı ve mali müşavirimizle.",
};

const template = (
  output: string,
  paper: Paper,
  source: string
): TemplateDefinition => ({
  key: `retail.${output}-${String(paper).toLowerCase()}`,
  name: OUTPUT_NAMES[output] as string,
  kind: String(paper).startsWith("receipt") ? "receipt" : "letter",
  paper,
  source,
});

/** The slips of the jeweller's and the pharmacy's own records. */
const registerSlips = (
  world: RetailWorld,
  {
    claims,
    openOf,
  }: {
    readonly claims: Claims;
    readonly openOf: (cart: string) => number;
  }
): void => {
  const { clock, headOf, outputs, program, read } = world;
  const one = (sql: string, id: string): StoredRow =>
    read.one<StoredRow>(sql, id) ??
    refuse("NOT_FOUND", "Yazdırılacak kayıt bulunamadı.");

  const jobOf = (id: string): StoredRow =>
    one(
      `SELECT j.*, o.version AS order_version, o.code AS number, o.status, o.opened_on, substr(o.planned_end, 1, 10) AS due_on,
        o.note AS condition, o.complaint AS wanted, o.customer_account_id AS account, t.code AS type_code,
        c.name AS customer, c.phone AS phone,
        (SELECT m.qty FROM retail_job_measure m WHERE m.work_order_id = o.id AND m.phase = 'intake') AS intake,
        (SELECT m.qty FROM retail_job_measure m WHERE m.work_order_id = o.id AND m.phase = 'delivery'
          ORDER BY m.id DESC LIMIT 1) AS delivered,
        (SELECT p.total FROM pos_cart p WHERE p.id = j.cart_id) AS paid
      FROM retail_job j JOIN workorder_work_order o ON o.id = j.work_order_id
      JOIN workorder_type t ON t.id = o.type_id JOIN party_account a ON a.id = o.customer_account_id
      JOIN party_contact c ON c.id = a.contact_id WHERE j.id = ?`,
      id
    );
  outputs.register({
    code: OUTPUT.repairSlip,
    fileName: (id, _params, printed) => ({
      of: printed["customer"] as string,
      document: jobOf(id).status === "delivered" ? "Teslim fişi" : "Kabul fişi",
      detail: jobOf(id).number as string,
    }),
    layouts: {
      "receipt-80": template(OUTPUT.repairSlip, "receipt-80", JOB_SOURCE),
      A5: template(OUTPUT.repairSlip, "A5", JOB_SOURCE),
    },
    title: (id) => {
      const { number, status } = jobOf(id);
      return `${status === "delivered" ? "Teslim fişi" : "Kabul fişi"} ${number as string}`;
    },
    data: (id, company) => {
      const job = jobOf(id);
      const isGiven = job.status === "delivered";
      return {
        company,
        document: {
          title: isGiven ? "TESLİM FİŞİ" : "KABUL FİŞİ",
          subtitle: job.number,
        },
        number: job.number,
        day: isGiven ? clock.today() : job.opened_on,
        customer: job.customer,
        phone: job.phone,
        piece: job.piece,
        condition: job.condition,
        wanted: job.wanted,
        kind: JOB_KINDS.find(
          ({ code }) => code === job.type_code
        )?.label.toLocaleLowerCase("tr"),
        intake: said(job.intake as number, "g"),
        delivered: isGiven ? said(job.delivered as number, "g") : "",
        waiting: !isGiven,
        fee: job.fee,
        dueOn: job.due_on,
        money:
          isGiven && job.cart_id !== null
            ? ownMoney(job.paid as number, openOf(job.cart_id as string))
            : null,
      };
    },
    // The slip in the customer's hand is what was written that day; a change to what it says and
    // the delivery are slips of their own.
    frozen: (id) => {
      const job = jobOf(id);
      return job.status === "delivered"
        ? `delivery ${String(job.order_version)}`
        : `intake ${JSON.stringify([job.account, job.piece, job.condition, job.wanted, job.fee, job.due_on])}`;
    },
    live: (id) => ({
      stamp: jobOf(id).status === "cancelled" ? "İPTAL EDİLDİ" : "",
    }),
  });

  const claimOf = (id: string): StoredRow =>
    one(
      `SELECT c.*, p.name AS patient, i.name AS institution FROM retail_claim c
        JOIN party_contact p ON p.id = c.patient_contact_id
        JOIN party_contact i ON i.id = c.institution_contact_id WHERE c.id = ?`,
      id
    );
  outputs.register({
    code: OUTPUT.claimBack,
    fileName: (id) => ({
      of: claimOf(id).patient as string,
      document: OUTPUT_NAMES[OUTPUT.claimBack] as string,
      detail: claimOf(id).no as string,
    }),
    layouts: { A5: template(OUTPUT.claimBack, "A5", CLAIM_SOURCE) },
    title: (id) =>
      `${OUTPUT_NAMES[OUTPUT.claimBack] as string} ${claimOf(id).no as string}`,
    data: (id, company) => {
      const claim = claimOf(id);
      const sold = claims.linesOf(id);
      return {
        company,
        isPriced:
          claim.cart_id !== null ||
          (claim.patient_share as number) +
            (claim.institution_share as number) !==
            0,
        document: { title: "REÇETE", subtitle: claim.no },
        claimOn: claim.claim_on,
        patient: claim.patient,
        institution: claim.institution,
        kind: CLAIM_KINDS.find(({ value }) => value === claim.kind)?.label,
        externalRef: claim.external_ref,
        authNo: claim.auth_no,
        place: [claim.group_code, claim.seq_no].filter(Boolean).join(" / "),
        prescriber: claim.prescriber,
        facility: claim.facility,
        lines: sold.map((line) => {
          const head = headOf(line.variant_id);
          const boxes = serialsOf(line);
          return {
            name: head.name,
            detail: [
              line.dosage,
              line.report_no === "" ? "" : `Rapor ${line.report_no}`,
              ...boxes.map(
                (serial) =>
                  (
                    read.one(
                      "SELECT serial_no AS no FROM stock_serial WHERE id = ?",
                      serial
                    ) as { no: string }
                  ).no
              ),
            ]
              .filter(Boolean)
              .join(" · "),
            quantity: said(line.qty, head.unit),
            isPriced: line.retail_amount !== 0,
            retail: line.retail_amount,
            patient: line.patient_amount,
            institution: line.institution_amount,
          };
        }),
        patientShare: claim.patient_share,
        priceDifference: claim.price_difference,
        examFee: claim.exam_fee,
        institutionShare: claim.institution_share,
      };
    },
    frozen: (id) => claimOf(id).cart_id !== null,
    live: (id) => ({
      stamp: claimOf(id).status === "cancelled" ? "İPTAL EDİLDİ" : "",
    }),
  });

  const periodOf = (id: string): StoredRow =>
    one(
      `SELECT d.*, i.name AS institution FROM retail_claim_period d
        JOIN party_contact i ON i.id = d.institution_contact_id WHERE d.id = ?`,
      id
    );
  outputs.register({
    code: OUTPUT.periodSummary,
    fileName: (id) => ({
      of: periodOf(id).institution as string,
      document: OUTPUT_NAMES[OUTPUT.periodSummary] as string,
      detail: periodOf(id).period as string,
    }),
    layouts: { A4: template(OUTPUT.periodSummary, "A4", PERIOD_SOURCE) },
    title: (_id, _params, printed) =>
      `${OUTPUT_NAMES[OUTPUT.periodSummary] as string} · ${(printed["document"] as { subtitle: string }).subtitle}`,
    data: (id, company) => {
      const period = periodOf(id);
      const rows = read.all<StoredRow>(
        `SELECT c.*, p.name AS patient FROM retail_claim c JOIN party_contact p ON p.id = c.patient_contact_id
          WHERE c.institution_contact_id = ? AND c.period = ? AND c.group_code = ? AND c.status = 'approved'
            AND c.cart_id IS NOT NULL AND c.deleted_at IS NULL ORDER BY c.seq_no, c.no`,
        period.institution_contact_id as string,
        period.period as string,
        period.group_code as string
      );
      const sum = (field: string): number =>
        rows.reduce((all, each) => all + (each[field] as number), 0);
      const billed = sum("institution_share");
      const examFees = sum("exam_fee");
      // As the screens write a month: 11.2026.
      const month = (period.period as string).split("-").reverse().join(".");
      return {
        company,
        document: {
          title: "DÖNEM İCMALİ",
          subtitle: [period.institution, month, period.group_code]
            .filter(Boolean)
            .join(" · "),
        },
        period: month,
        count: rows.length,
        claims: rows.map((each) => ({
          seq: each.seq_no,
          day: each.claim_on,
          patient: each.patient,
          authNo: each.auth_no,
          total:
            (each.patient_share as number) + (each.institution_share as number),
          patientShare: each.patient_share,
          institutionShare: each.institution_share,
        })),
        total: sum("patient_share") + billed,
        // Both come off the total, so that the paper's own sum closes.
        patientShare: 0 - sum("patient_share"),
        examFees: 0 - examFees,
        owed: billed - examFees,
      };
    },
    // A month opened again and billed anew has a paper of its own; the first one stays as it was.
    frozen: (id) => {
      const { document_id, finalize_ref, status } = periodOf(id);
      if (status !== "finalized") return false;
      const isAnew =
        read.one(
          `SELECT 1 FROM party_movement WHERE source_type IN ('${SOURCES.PERIOD_SOURCE}', '${SOURCES.EXAM_SOURCE}')
            AND source_id = ? AND reversed_by IS NOT NULL LIMIT 1`,
          id
        ) !== undefined;
      return isAnew ? ((document_id ?? finalize_ref) as string) : true;
    },
  });

  outputs.register({
    code: OUTPUT.depositSlip,
    fileName: (_id, _params, printed) => ({
      of: printed["customer"] as string,
      document: OUTPUT_NAMES[OUTPUT.depositSlip] as string,
      detail: printed["day"] as string,
    }),
    layouts: {
      "receipt-80": template(OUTPUT.depositSlip, "receipt-80", DEPOSIT_SOURCE),
    },
    title: (_id, _params, printed) =>
      `${OUTPUT_NAMES[OUTPUT.depositSlip] as string} · ${printed["customer"] as string}`,
    data: (id, company) => {
      const debt = one(
        `SELECT d.*, c.name AS customer FROM retail_item_debt d JOIN party_contact c ON c.id = d.contact_id
          WHERE d.id = ?`,
        id
      );
      if (debt.kind !== "held_for_customer")
        refuse("WRONG_STATUS", "Fiş yalnız emanet kalan ürün için basılır.");
      const head = headOf(debt.variant_id as string);
      return {
        company,
        document: {
          title: "EMANET İLAÇ FİŞİ",
          subtitle: (debt.opened_on as string).split("-").reverse().join("."),
        },
        day: debt.opened_on,
        customer: debt.customer,
        product: head.name,
        quantity: said(debt.qty as number, head.unit),
        note: debt.note,
      };
    },
    // Only its note can be written anew.
    frozen: (id) =>
      `deposit ${one("SELECT note FROM retail_item_debt WHERE id = ?", id).note as string}`,
  });

  outputs.register({
    code: OUTPUT.privacyNotice,
    title: (_id, _params, printed) =>
      `${OUTPUT_NAMES[OUTPUT.privacyNotice] as string} · ${printed["customer"] as string}`,
    fileName: (_id, _params, printed) => ({
      of: printed["customer"] as string,
      document: OUTPUT_NAMES[OUTPUT.privacyNotice] as string,
    }),
    layouts: { A4: template(OUTPUT.privacyNotice, "A4", PRIVACY_SOURCE) },
    data: (id, company) => ({
      company,
      // The person writes to the address: without one the text would send them nowhere.
      controller: company.address
        ? company.legalName || company.name
        : refuse(
            "INVALID",
            "Bilgilendirme metninde işletmenin adresi yazar. Ayarlar › Firma'da adresinizi yazıp yeniden yazdırın."
          ),
      document: {
        title: "KİŞİSEL VERİLERİNİZ HAKKINDA BİLGİLENDİRME",
        subtitle: "",
      },
      ...(program.isModuleOn("claims") ? PHARMACY_PRIVACY : SHOP_PRIVACY),
      customer: one("SELECT * FROM party_contact WHERE id = ?", id).name,
      day: clock.today(),
    }),
    frozen: () => false,
  });
};

export { OWN_MONEY, ownMoney, registerSlips };
