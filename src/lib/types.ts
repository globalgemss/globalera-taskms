export type Role = 'admin' | 'manager' | 'staff'
export type OrgFeatureKey =
  | 'tasks_projects' | 'self_tasks' | 'time_tracking' | 'calendar_planning'
  | 'attendance_gps' | 'location_geofence' | 'biometric_sync' | 'payroll_rent' | 'reports_analytics'
  | 'team_chat' | 'document_drive' | 'notes_voice' | 'notices_board'
  | 'sms_notifications' | 'ai_assistant'
export const ORG_FEATURE_META: { key: OrgFeatureKey; label: string; group: string }[] = [
  { key: 'tasks_projects', label: 'Workspaces, Projects & Tasks', group: 'Core Work' },
  { key: 'self_tasks', label: 'Staff Self Tasks', group: 'Core Work' },
  { key: 'time_tracking', label: 'Live Timer & Duty Hours', group: 'Core Work' },
  { key: 'calendar_planning', label: 'Calendar & Work Planning', group: 'Core Work' },
  { key: 'attendance_gps', label: 'Attendance & Leave', group: 'HR & Finance' },
  { key: 'location_geofence', label: 'GPS Geofence / Location Service', group: 'HR & Finance' },
  { key: 'biometric_sync', label: 'Biometric Device Sync', group: 'HR & Finance' },
  { key: 'payroll_rent', label: 'Payroll, Payslips & Rent', group: 'HR & Finance' },
  { key: 'reports_analytics', label: 'Reports & Analytics', group: 'HR & Finance' },
  { key: 'team_chat', label: 'Team Chat / DM', group: 'Communication & Files' },
  { key: 'document_drive', label: 'Document Drive & My Drive', group: 'Communication & Files' },
  { key: 'notes_voice', label: 'Notes, Sticky & Voice', group: 'Communication & Files' },
  { key: 'notices_board', label: 'Notices Board', group: 'Communication & Files' },
  { key: 'sms_notifications', label: 'Aakash SMS Alerts', group: 'Integrations' },
  { key: 'ai_assistant', label: 'Gemini AI Assistant', group: 'Integrations' },
]
export function hasOrgFeature(features: Record<string, boolean> | undefined | null, key: OrgFeatureKey): boolean {
  if (!features || typeof features !== 'object') return true
  if (Object.hasOwn(features, key)) return Boolean(features[key])
  return true
}
export type Organization = {id:string,code:string,name:string,logo_url?:string|null,plan:string,status:string,max_users:number,max_workspaces?:number,max_projects?:number,max_storage_mb?:number,max_file_size_mb?:number,sms_monthly_limit:number,ai_monthly_limit?:number,max_biometric_devices?:number,max_office_locations?:number,sms_enabled:boolean,sms_on_leave:boolean,sms_on_urgent_task:boolean,ai_enabled:boolean,features?:Record<string,boolean>,duty_start_time?:string|null,duty_end_time?:string|null,weekly_off_days?:string|null,expires_at?:string|null}
export type Profile = {id:string,org_id?:string,is_super_admin?:boolean,organization?:Organization|null,user_code:string,full_name:string,email:string,phone:string|null,alternate_phone?:string|null,address?:string|null,joining_date?:string|null,avatar_url?:string|null,designation:string|null,department_id:string|null,manager_id:string|null,role:Role,status:string,duty_start_time?:string|null,duty_end_time?:string|null,weekly_off_days?:string|null,created_at:string,unit_memberships?:{unit_id:string,role:string,status:string}[],departments?:{name:string}|null}
export type Project = {id:string,project_no:string,name:string,status:string,description:string|null,manager_id:string|null,created_at:string,unit_id?:string}
export type TaskLabel = {id:string,name:string,color:string}
export type TaskTemplate = {id:string,unit_id:string|null,name:string,title:string,description:string|null,priority:string,estimated_minutes:number,checklist_json:string|null,cover_value:string|null,labels_json:string|null,created_at:string}
export type Task = {id:string,unit_id?:string,task_no:string,title:string,description:string|null,project_id:string|null,priority:string,status:string,progress:number,start_date:string|null,due_date:string|null,due_time:string|null,created_by:string,supervisor_id:string|null,created_at:string,updated_at:string,completed_at:string|null,archived_at?:string|null,cover_value?:string|null,labels_json?:string|null,estimated_minutes?:number,projects?:{name:string}|null,task_assignees?:{user_id:string,progress:number,profiles?:{full_name:string}|null}[]}
export type Notice = {id:string,unit_id?:string,title:string,message:string,priority:string,target_type:string,start_date:string|null,end_date:string|null,is_active:boolean,created_at:string,notice_reads?:{user_id:string}[]}
export type Timeline = {id:string,entry_type:string,description:string,created_at:string,actor_id:string|null}
export type TaskNote = {id:string,body:string,visibility:string,created_at:string,author_id:string}
export type Followup = {id:string,followup_at:string,method:string,outcome:string|null,remarks:string|null,created_at:string,task_id:string,tasks?:{task_no:string,title:string}|null}