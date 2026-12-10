"use client";

import { useState } from "react";
import { useApi, useData, type Named } from "./api";
import { ActionDialog, DataTable, Field, PageTitle, Result, Section } from "./components";
import { getText, NamedOptions } from "./cases";

type Catalog = {
  projects: Named[];
  programs: { id: string; unit: { name: string } }[];
  items: { id: string; name: string; unit: string; active: boolean; projects: { project: Named }[];
    programs: { program: { unit: { name: string } } }[] }[];
};

export function ServiceCatalog() {
  const { request, refresh } = useApi();
  const result = useData<Catalog>("/service-catalog");
  const [notice, setNotice] = useState("");
  return <><PageTitle title="دليل الخدمات"/>
    <Result result={result}>{catalog => <Section title="أنواع الخدمات" action={<ActionDialog title="إضافة نوع خدمة" onSubmit={async form => {
      await request("/service-catalog", { method: "POST", financial: true, body: {
        name: getText(form, "name"), unit: getText(form, "unit"),
        projectIds: form.getAll("projectId"), programIds: form.getAll("programId"),
      } });
      setNotice("حُفظ نوع الخدمة وأصبح متاحًا في الإحالات المرتبطة."); refresh();
    }}>{() => <>
      <Field label="اسم نوع الخدمة"><input name="name" maxLength={160} required/></Field>
      <Field label="وحدة القياس"><input name="unit" maxLength={160} required/></Field>
      <Field label="البرامج التي تقدم الخدمة" hint="يمكن اختيار أكثر من برنامج."><select name="programId" multiple>
        <NamedOptions items={catalog.programs.map(row => ({ id: row.id, name: row.unit.name }))}/></select></Field>
      <Field label="المشروعات التي تقدم الخدمة" hint="يمكن اختيار أكثر من مشروع."><select name="projectId" multiple>
        <NamedOptions items={catalog.projects}/></select></Field>
    </>}</ActionDialog>}>
      <p className="subtle">يعرّف الدليل أنواع الخدمات ووحداتها. يُثبت التسليم من شاشة الإحالة.</p>
      {notice && <p role="status">{notice}</p>}
      <DataTable headers={["نوع الخدمة", "وحدة القياس", "البرامج", "المشروعات", "الحالة", "الإجراء"]} rows={catalog.items.map(item => [
        item.name, item.unit, item.programs.map(row => row.program.unit.name).join("، ") || "—",
        item.projects.map(row => row.project.name).join("، ") || "—", item.active ? "نشط" : "معطّل",
        <ActionDialog key={item.id} title={item.active ? "تعطيل نوع الخدمة" : "إعادة تفعيل نوع الخدمة"} onSubmit={async () => {
          await request("/service-catalog/" + item.id, { method: "PATCH", body: { active: !item.active } });
          setNotice(item.active ? "عُطّل نوع الخدمة وظلت التسليمات القديمة في السجل." : "أعيد تفعيل نوع الخدمة.");
          refresh();
        }}>{() => <p>{item.name}</p>}</ActionDialog>,
      ])} empty="أضف أول نوع خدمة من الدليل."/>
    </Section>}</Result>
  </>;
}
