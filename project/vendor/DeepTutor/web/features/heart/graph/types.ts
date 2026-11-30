export type Snapshot={job_id?:string;assessed_mastered:boolean;learning_stage:string;next_review_at:string|null;synced_at:string}
export type StudentState={kind:string;mapping_status:string;knowledge_point_id?:string;objective_id?:string;mapping_id?:string;knowledge_point_ids?:string[];snapshot?:Snapshot|null;sync_pending?:boolean;sync_blocked?:boolean;review_due?:boolean}
export type GraphNode={id:string;type:string;description:string;chapter:number;state:StudentState}
export type GraphPayload={course_id:string;release_id:string;release_status:string;catalog_version:string;mapping_version:string;catalog_available:boolean;nodes:GraphNode[];edges:{source:string;target:string;weight:number;description:string;relation:string}[];truncated:boolean;edges_truncated:boolean;limit:number;chapter:number;document:{id:string;version:string;chapter:number}}
export type NodeDetail=GraphPayload&{node:GraphNode;sources:{id:string;text:string;file:string;heading:string}[];mappings:{id:string;kc_id:string;objective_id:string;document_version:string}[]}
export const stateLabel=(kind:string)=>({mastered:'已掌握',not_mastered:'还没掌握',unknown:'暂无测评记录',ambiguous:'对应多个知识点',unmapped:'未对应知识点',version_unavailable:'暂无学习记录'}[kind]??'未知状态')

export type NodeType = {
  x: number
  y: number
  label: string
  size: number
  color: string
  highlighted?: boolean
}
export type EdgeType = {
  label: string
  type?: string
  originalWeight?: number
  size?: number
  color?: string
  hidden?: boolean
}
