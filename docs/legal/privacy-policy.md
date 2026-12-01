# BentoMinder Privacy Policy / プライバシーポリシー

Draft for the product owner's review. **Not legal advice**: have it reviewed before launch (children's health information is involved).
Placeholders to confirm before publishing: **[OPERATOR NAME]**, the contact address, the effective date.
Facts below come from ADR 014/015/016 and the in-app notices (`design/copy.md` §22.1, `consent.*`); if the app changes, change this page in the same commit.

---

## 日本語

最終更新日：**[YYYY年M月D日]**　運営者：**[運営者の氏名または屋号]**　連絡先：**q.milavec+bentominder@gmail.com**

BentoMinder（以下「本アプリ」）は、幼稚園・保育園の給食とお弁当の予定を保護者が管理するためのアプリです。

### 1. 取得・保存する情報
| 情報 | 目的 | 保存場所 |
|---|---|---|
| ログイン情報（メールアドレス、Googleでログインした場合は表示名・写真のURL）、アカウントID | ログイン、同意の記録、家族の確認 | Firebase Authentication（Google） |
| お子さまのプロフィールと好み、アレルギーと食事の情報（健康に関わる情報）、読み取った献立、家族の予定と決定、設定 | カレンダー・お弁当の提案・お知らせの表示 | **この端末**。「家族で共有」に同意した場合のみ、Firestore（日本・東京）にも保存 |
| 家族のメンバー情報（表示名、メールアドレス、同意した日と版） | 家族のもう1人との共有 | Firestore（日本・東京） |
| 利用回数の記録（アカウントIDから作った識別子と回数・時刻） | AI読み取りの利用上限の管理 | Firestore（日本・東京） |
| サーバーの動作記録（IPアドレスなど、サーバーが自動で残すもの） | 障害の調査・不正利用の防止 | Google Cloud |

献立表のPDFそのものは、保存しません。広告用の識別子、位置情報、連絡先、解析（アナリティクス）は使いません。

### 2. AI（Gemini）での献立の読み取り
「同意して読み取る」を押した場合にだけ、**園が公開している献立表のPDF**を、Googleの生成AIサービス（Gemini）に送り、カレンダー用のデータに変換します。お子さまの名前・年齢・アレルギー・好み、ご家族の予定は送りません。無料枠のため、送った内容と結果がGoogleのサービス改善に使われ、担当者が内容を読む場合があります（Geminiの利用規約）。この機能は日本国内での利用を想定しています。

### 3. 利用目的と第三者提供
情報は上記の目的にだけ使います。販売・広告には使いません。次のサービス提供者に処理を委託します：Google（Firebase Authentication、Cloud Functions、Firestore、Gemini API）。法令に基づく場合を除き、これ以外の第三者には提供しません。
運営者は、保存先の管理画面から、技術的にはデータを見られる状態にありますが、データは見ないことにしており、使いません。

### 4. 家族との共有
「家族で共有」はあなたが同意した場合にだけ始まります。見られるのは、その家族の2人だけです。

### 5. 保存期間と削除
- **この端末のデータ**：設定の「すべてのデータを削除」で消せます。アプリを削除しても消えます。
- **オンラインの家族データ**：設定の「家族を抜ける」または「家族のオンラインデータを削除」で消せます。実行すると、サーバーのデータが削除されます。
- **アカウント（ログイン情報）の削除**：設定の「アカウント」にある「アカウントを削除」で、アプリの中から削除できます（ログイン用のアカウントと、あなたが家族の最後の1人ならオンラインの家族データが消えます）。アプリを使えない場合は、https://mrdrah.github.io/BentoMinder/account-deletion.html の案内、または上の連絡先からご依頼ください。
- 書き出し：設定の「データを書き出す」でJSONファイルにして受け取れます。

### 6. 保護者向けです
本アプリは保護者（18歳以上）が使うものです。お子さま本人がアカウントを作ることはできません。「同意して進む」を押すと、あなたがお子さまの親または保護者であることを確認したことになります。

### 7. 安全管理
通信はHTTPSで保護されます。オンラインのデータは、ログインした家族のメンバーだけが、サーバーの確認を通してのみ読み書きできます。

### 8. 改定
内容を変えるときは、このページを更新し、重要な変更は、アプリの中で同意をもう一度お願いします。

### 9. お問い合わせ
**q.milavec+bentominder@gmail.com**

---

## English

Last updated: **[Month D, YYYY]**  Operator: **[OPERATOR NAME]**  Contact: **q.milavec+bentominder@gmail.com**

BentoMinder ("the app") helps parents manage a child's school lunch and homemade bento days.

### 1. What we collect and store
| Data | Why | Where |
|---|---|---|
| Sign-in data (email address; for Google sign-in also display name and photo URL) and an account ID | Sign-in, recording consent, recognising family members | Firebase Authentication (Google) |
| Your child's profile and preferences, allergies and diet (health-related information), menus read from the school PDF, your family's plans and decisions, settings | Calendar, bento suggestions, reminders | **This device**. Also in Firestore (Tokyo, Japan) only if you agree to share with your family |
| Family member details (display name, email address, date and version of consent) | Sharing with the other family member | Firestore (Tokyo, Japan) |
| Usage counters (an identifier derived from your account ID, counts and times) | Limits on AI menu reading | Firestore (Tokyo, Japan) |
| Server logs (such as IP address, kept automatically by the server) | Troubleshooting and abuse prevention | Google Cloud |

The menu PDF itself is not stored. We do not use advertising IDs, location, contacts or analytics.

### 2. AI menu reading (Gemini)
Only after you press "Agree and read", **the public menu PDF from your school** is sent to Google's generative AI service (Gemini) to turn it into calendar data. Your child's name, age, allergies and preferences and your family's plans are not sent. On the free tier Google may use what is sent and the result to improve its products, and human reviewers may read it (Gemini API terms). The feature is meant for use in Japan.

### 3. Use and sharing
We use the data only for the purposes above, and never sell it or use it for advertising. We rely on Google (Firebase Authentication, Cloud Functions, Firestore, Gemini API) to process it. We do not share it with anyone else except where the law requires.
The person who runs the app can technically reach stored data through the hosting console. They do not look at it and do not use it.

### 4. Sharing with your family
Sharing starts only when you agree. Only the two people in that family can see the data.

### 5. Retention and deletion
- **Data on this device:** delete it in Settings ("Delete all data"), or by uninstalling the app.
- **Online family data:** in Settings choose "Leave the family" or "Delete the family's online data". Doing so deletes the data from our servers.
- **Deleting your account (sign-in data):** in Settings, in the Account card, press "Delete account" (this removes your sign-in account and, if you are the last member of your family, the family's online data). If you cannot use the app, follow https://mrdrah.github.io/BentoMinder/account-deletion.html or write to the contact address above.
- Export: Settings > "Export my data" gives you a JSON file.

### 6. For parents
The app is for parents and guardians aged 18 or over. A child cannot create an account. By pressing "Agree and continue" you confirm that you are the child's parent or guardian.

### 7. Security
Traffic is protected with HTTPS. Online data can be read or written only by members of the signed-in family, through a server-side check.

### 8. Changes
We will update this page when things change and, for important changes, ask for your agreement again in the app.

### 9. Contact
**q.milavec+bentominder@gmail.com**
