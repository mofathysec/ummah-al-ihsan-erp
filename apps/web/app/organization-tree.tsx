"use client";

import { roles, useApi, useData, type Role } from "./api";
import { getText, NamedOptions, type CaseOptions } from "./cases";
import { ActionDialog, DataTable, Field, PageTitle, Result, Section } from "./components";

type Unit = { id: string; name: string; parentId: string | null; program: { fields: { id: string; name: string }[] } | null };
type Assignment = { id: string; name: string; username: string; role: Role; unitId: string | null };
type Tree = { units: Unit[]; assignments: Assignment[] };

function UnitBranch({ unit, units }: { unit: Unit; units: Unit[] }) {
  const children = units.filter(row => row.parentId === unit.id);
  return <li>{children.length || unit.program ? <details open={["board", "executive", "operations"].includes(unit.id)}>
    <summary>{unit.name}</summary><ul>{children.map(child => <UnitBranch key={child.id} unit={child} units={units}/>)}
      {unit.program?.fields.map(field => <li key={field.id}>{field.name}</li>)}</ul>
  </details> : unit.name}</li>;
}

export function OrganizationTree() {
  const { session, request, refresh } = useApi();
  const settings = session!.user.role === "SYSADMIN";
  const tree = useData<Tree>("/organization-tree");
  const options = useData<CaseOptions>(settings ? "/case-options" : null);
  const leads = useData<{ id: string; name: string }[]>(settings ? "/case-project-leads" : null);
  return <><PageTitle title="الهيكل التنظيمي"/>
    <Result result={tree}>{data => <>
      <Section title="الشجرة الرسمية"><ul className="organization-tree">
        {data.units.filter(row => !row.parentId).map(unit => <UnitBranch key={unit.id} unit={unit} units={data.units}/>)}
      </ul></Section>
      {!!data.assignments.length && <Section title="التبعية الإدارية للحسابات">
        <DataTable headers={["الحساب", "الدور الوظيفي", "الوحدة الإدارية", "الإجراء"]} rows={data.assignments.map(user => [
          user.name, roles[user.role], data.units.find(unit => unit.id === user.unitId)?.name ?? "للمراجعة",
          settings && <ActionDialog title={"تعديل تبعية " + user.name} button="تعديل التبعية" onSubmit={async form => {
            await request("/staff-units/" + user.id, { method: "PATCH", body: { unitId: getText(form, "unitId") ?? null } }); refresh();
          }}>{() => <Field label="الوحدة"><select name="unitId" defaultValue={user.unitId ?? ""}><option value="">استخدام إدارة ملف الموظف</option>
            <NamedOptions items={data.units}/></select></Field>}</ActionDialog>,
        ])}/>
      </Section>}
    </>}</Result>
    {settings && <Result result={options}>{data => <>
      <Section title="مراجعة تصنيف المشروعات">
        <DataTable headers={["المشروع القائم", "البرنامج والمجال", "إسناد خدمة الحالات", "الإجراء"]} rows={data.projects.map(project => {
          const program = data.programs.find(row => row.fields.some(field => field.id === project.programFieldId));
          const field = program?.fields.find(row => row.id === project.programFieldId);
          return [project.name, field ? program!.unit.name + " · " + field.name : "للمراجعة",
            leads?.data?.find(lead => lead.id === project.caseLeadId)?.name ?? "فريق المشروع القائم",
            <ActionDialog key={project.id} title={"تصنيف " + project.name} button="مراجعة المجال" onSubmit={async form => {
              await request("/project-classification/" + project.id, { method: "PATCH", body: {
                fieldId: getText(form, "fieldId") ?? null, caseLeadId: getText(form, "caseLeadId") ?? null,
              } }); refresh();
            }}>{() => <>
              <Field label="البرنامج ومجال العمل"><select name="fieldId" defaultValue={project.programFieldId ?? ""}>
                <option value="">للمراجعة</option>{data.programs.map(row => <optgroup key={row.id} label={row.unit.name}>
                  <NamedOptions items={row.fields}/></optgroup>)}
              </select></Field>
              <Field label="مسؤول خدمة الحالات للمشروع"><select name="caseLeadId" defaultValue={project.caseLeadId ?? ""}>
                <option value="">فريق المشروع القائم</option><NamedOptions items={leads?.data ?? []}/>
              </select></Field>
            </>}</ActionDialog>];
        })}/>
      </Section>
      <Section title="صلاحيات إدارة الحالات">
        <DataTable headers={["الموظف", "الملاحظات الحساسة", "المرفقات", "التصدير الشخصي", "الإجراء"]} rows={data.workers.map(worker => [
          worker.name, worker.caseAccess?.notes ? "متاحة" : "محجوبة", worker.caseAccess?.attachments ? "متاحة" : "محجوبة",
          worker.caseAccess?.exportPersonal ? "متاح" : "محجوب",
          <ActionDialog key={worker.id} title={"صلاحيات " + worker.name} button="تعديل الصلاحيات" onSubmit={async form => {
            await request("/case-access/" + worker.id, { method: "PATCH", body: {
              notes: form.has("notes"), attachments: form.has("attachments"), exportPersonal: form.has("exportPersonal"),
            } }); refresh();
          }}>{() => <>
            <label className="check-option"><input name="notes" type="checkbox" defaultChecked={worker.caseAccess?.notes}/>الملاحظات ووسيلة الاتصال</label>
            <label className="check-option"><input name="attachments" type="checkbox" defaultChecked={worker.caseAccess?.attachments}/>المرفقات الخاصة</label>
            <label className="check-option"><input name="exportPersonal" type="checkbox" defaultChecked={worker.caseAccess?.exportPersonal}/>تصدير تفاصيل المستفيدين</label>
          </>}</ActionDialog>,
        ])} empty="أضف حسابًا بدور مسؤول الحالات من شاشة الحسابات."/></Section>
    </>}</Result>}
  </>;
}
