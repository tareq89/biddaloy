<!-- guide:meta
feature: academics.subjects
title: Adding the school's subjects
summary: Add the subjects your school teaches, change their name or code, and delete a subject nothing uses.
roles: [ADMIN]
sources:
  - client-admin/src/routes/_staff/subjects/index.tsx
  - client-admin/src/routes/_staff/subjects/-subject-form-dialog.tsx
  - client-admin/src/routes/_staff/subjects/-delete-subject-dialog.tsx
  - client-admin/src/routes/_staff/subjects/import.tsx
  - server/src/modules/academics/subjects.service.ts
  - server/src/modules/academics/subject-import.service.ts
labels: [subjects:*, nav:items.subjects, nav:groups.academics, common:accessDenied.*]
helpIds:
  [
    academics.subjects,
    academics.subjects.action.add,
    academics.subjects.action.import#task-import,
    academics.subjects.action.delete#task-delete,
    academics.subjects.field.code,
  ]
devices: [desktop, phone]
entry: [sidebar, palette]
keywords: [বিষয়, কোড, নতুন বিষয়, subject, code, new subject]
appVersion: 0.1.0 (d9dcee036)
owner: tareq89
lastVerified: 2026-12-30
knownIssues: []
-->

# Adding the school's subjects

Add the subjects your school teaches, change them, and delete one that nothing uses.

**Where to go:** in the left menu, **Academics → Subjects**.
**Before you start:** you must be the school Admin ([who can do what](#roles)).

This is one list for the whole school. A subject you add here is not in any class yet. Each class picks from this list on its own page: [Attach subjects](classes.md#task-subjects).

[Add a subject](#task-main) · [Upload many subjects](#task-import) · [Change a subject](#task-edit) · [Delete a subject](#task-delete) · [Problems and fixes](#trouble)

**On this page**

- [Add a subject](#task-main)
- [How to tell the subject was added](#confirm)
- [Other situations](#other)
  - [Upload many subjects from a file](#task-import)
  - [Change a subject](#task-edit)
  - [Delete a subject](#task-delete)
- [Problems and fixes](#trouble)
- [Who can do what](#roles)
- [Learn more](#more)

---

## Add a subject <a href="#task-main" id="task-main"></a>

1. In the left menu, press **Academics → Subjects**.

   → The list has the columns **Name (English)**, **Name (Bangla)**, **Code** and **Status**.

2. At the top of the page, press **Add subject**.

   → The **Add subject** dialog opens. From the search box (Ctrl+K), typing **Add subject** opens the same dialog.

3. Fill in **Name (English)**, for example `Arabic`, and **Code**, for example `ARA`. If you like, also give **Name (Bangla)**.

   → If you leave one empty, it shows **English name is required** or **Code is required**.

4. Press **Save**.

   → The dialog closes and the subject is in the list.

Next, open the class and add the subject on its **Subjects** tab: [Attach subjects](classes.md#task-subjects).

---

## How to tell the subject was added <a href="#confirm" id="confirm"></a>

| Where it is                     | What you see                                      | What to do                                        |
| ------------------------------- | ------------------------------------------------- | ------------------------------------------------- |
| **Only on your screen**         | The dialog is still open                          | Press **Save**                                    |
| **Reached the school's system** | The dialog has closed; the subject is in the list | Now [add it to a class](classes.md#task-subjects) |

---

## Other situations <a href="#other" id="other"></a>

### Upload many subjects from a file <a href="#task-import" id="task-import"></a>

1. At the top of the page, press **Upload (CSV)**.

   → The **Upload subjects** page opens.

2. Press **Download template** and open the file. Write one subject per row. Keep the header row and delete the example row.

   | name_en     | name_bn | code |
   | ----------- | ------- | ---- |
   | Mathematics | গণিত    | MATH |
   | Arabic      | আরবি    | ARA  |

   `name_bn` can be empty. Each `code` must be different.

3. Press **Choose file** and pick your file (CSV or XLSX, up to 5 MB and 500 subjects).

   → The page shows the subjects it found. Nothing is saved yet.

4. Press **Add 2 subjects** (the button shows your own number).

   → You see **2 subjects added.**

**If a row has a problem:** the page shows the row, the column and the reason, and the button stays off. Correct the file and upload it again. The file is saved whole or not at all.

### Change a subject <a href="#task-edit" id="task-edit"></a>

1. At the end of the subject's row, press **Edit subject**.
2. Change the name or code, then press **Save**.

   → The new name shows everywhere the subject is used.

**To stop using a subject:** take the tick off **Active (classes can pick it)** and press **Save**. The **Status** becomes **Inactive**. It no longer comes up when you add subjects to a class. Classes that already have it keep it.

### Delete a subject <a href="#task-delete" id="task-delete"></a>

Only a subject that is not linked to anything can be deleted, for example one added by mistake.

1. At the end of the subject's row, press **Delete subject**.
2. In the dialog, press **Delete**.

   → The subject goes from the list. This cannot be undone.

**If it is linked:** the subject stays, and the dialog names what it is linked to, for example "This subject is linked to classes and teacher assignments". A link can be a class, a teacher's duty, an exam, marks, homework, a routine, a syllabus or attendance. Remove those first ([take it off the class](classes.md#task-subjects), [remove the teacher's duty](../people/teaching-assignments.md)), or turn off **Active** instead.

---

## Problems and fixes <a href="#trouble" id="trouble"></a>

| What you see                                                     | What to do                                                                     | Who can help |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------ |
| **Another subject already has this code. Use a different code.** | Look in the list for the subject with that code. Give yours a different code.  | Admin        |
| **A subject with this code already exists.** (when uploading)    | Delete that row from the file, or give it a different code. Then upload again. | Admin        |
| **This code is used more than once in the file.**                | Give each subject in the file its own code. Then upload again.                 | Admin        |
| **This subject is linked to …, so it cannot be deleted.**        | See [Delete a subject](#task-delete).                                          | Admin        |
| **Failed to load subjects**                                      | Check the internet and reload the page.                                        | Admin        |
| **Failed to save subject** or **Failed to delete subject**       | Check the internet and press the button again.                                 | Admin        |
| The new subject does not come up when you add it to a class      | See that its **Status** is **Active**.                                         | Admin        |
| **You don't have access to this page.**                          | Only the Admin sees this page. Press **Back to dashboard**.                    | Admin        |

---

## Who can do what <a href="#roles" id="roles"></a>

| Role        | See the list, add, upload, change, delete |
| ----------- | ----------------------------------------- |
| Admin       | Yes                                       |
| Other roles | No                                        |

For other roles, **Subjects** is not in the left menu.

---

## Learn more <a href="#more" id="more"></a>

<details>
<summary><strong>What the fields mean</strong></summary>

<!-- guide:generated:fields:subjects -->

| Field          | What to enter                                                                                                     | Required? |
| -------------- | ----------------------------------------------------------------------------------------------------------------- | --------- |
| Name (English) | The subject's name in English, for example Mathematics. Up to 100 characters.                                     | Yes       |
| Name (Bangla)  | The name in Bangla. If empty, the English name shows in its place.                                                | No        |
| Code           | A short code that no other subject of the school has, for example MATH. Up to 20 characters.                      | Yes       |
| Active         | Only an active subject can be added to a class. Turning it off does not take it off classes that already have it. | No        |

<!-- /guide:generated -->

</details>

<figure>
  <img src="diagrams/academics-subjects-overview.svg" alt="The school's subject list goes to a class; from the class come teacher duties, routine, homework and exams" width="720">
  <figcaption><em>A subject goes from the school's list to a class, and then to the work of the class</em></figcaption>
</figure>

**Related pages**

- [**Arranging classes, sections and subjects**](classes.md) — add a subject to a class.

---

_Version 0.1.0 · Last checked 2026-12-30_
