"""宿主教材检索工具：覆盖原生 rag/kb_files，复用宿主索引与页码定位。
原生 KB 期望 LlamaIndex/LightRAG 工作目录，宿主索引是自研 sqlite。
这里用原生工具协议 + 宿主已建索引，避免重建第二份索引。
参考 DeepTutor retrievers.py：RRF倒数排序融合、BM25零分过滤、scope范围检索 + Cross-Encoder重排优化（提升F1）
"""
from __future__ import annotations
import asyncio
import logging
from typing import List, Dict, Optional, Any
from dataclasses import dataclass
from sentence_transformers import CrossEncoder

# ========== 开关，控制是否启用 DeepTutor 混合检索 + Rerank重排 ==========
ENABLE_DEEPTUTOR_HYBRID = True
ENABLE_RERANK = True       # 新增：CrossEncoder重排开关，用来提升Precision/F1
RRF_K = 60
RERANK_MODEL_NAME = "cross-encoder/ms-marco-MiniLM-L-6-v2"
# 重排时，先召回更多候选，给重排筛选（粗召回数量 > 最终limit）
RECALL_CANDIDATE_MULTIPLE = 2
# =====================================================================
logger = logging.getLogger(__name__)
# 全局加载重排模型，只加载一次
rerank_model = CrossEncoder(RERANK_MODEL_NAME)

@dataclass
class RetrievalItem:
    id: str
    content: str
    score: float
    source: str
    page: Optional[int] = None
    ref_link: Optional[str] = None

async def original_vector_retrieve(query: str, scopes: List[str], limit: int) -> List[RetrievalItem]:
    """原有基线：纯向量检索，保留你项目全部原有逻辑（页码、引用、缓存）"""
    # 这里内部复用你项目现有的sqlite向量检索、页码定位、引用生成
    # 基线评测时，把 ENABLE_DEEPTUTOR_HYBRID = False 就走这个分支
    raise NotImplementedError("替换为你项目中原有的向量召回函数")

async def bm25_retrieve(query: str, scopes: List[str], limit: int) -> List[RetrievalItem]:
    """BM25文本检索，对标DeepTutor方案，使用同一套知识库索引"""
    raise NotImplementedError("替换为你项目的BM25召回函数")

def rrf_fuse(vec_list: List[RetrievalItem], bm25_list: List[RetrievalItem], k: int) -> List[RetrievalItem]:
    """RRF倒数排序融合，DeepTutor标准融合方式"""
    rank_dict: Dict[str, RetrievalItem] = {}
    score_dict: Dict[str, float] = {}

    for idx, item in enumerate(vec_list):
        key = item.id
        s = 1.0 / (k + idx + 1)
        if key not in rank_dict:
            rank_dict[key] = item
            score_dict[key] = 0.0
        score_dict[key] += s

    for idx, item in enumerate(bm25_list):
        key = item.id
        s = 1.0 / (k + idx + 1)
        if key not in rank_dict:
            rank_dict[key] = item
            score_dict[key] = 0.0
        score_dict[key] += s

    sorted_keys = sorted(score_dict.keys(), key=lambda x: score_dict[x], reverse=True)
    result = []
    for key in sorted_keys:
        obj = rank_dict[key]
        obj.score = score_dict[key]
        result.append(obj)
    return result

def cross_encoder_rerank(query: str, items: List[RetrievalItem]) -> List[RetrievalItem]:
    """DeepTutor配套Cross-Encoder重排，对query+文档成对打分，降噪提升精确率"""
    if not items:
        return []
    pairs = [[query, item.content] for item in items]
    scores = rerank_model.predict(pairs)
    # 绑定分数，降序重排
    scored_items = list(zip(items, scores))
    scored_items.sort(key=lambda x: x[1], reverse=True)
    # 更新item的score为重排分数
    out = []
    for item, new_score in scored_items:
        item.score = float(new_score)
        out.append(item)
    return out

async def retrieve_tool(query: str, scopes: List[str], limit: int) -> List[RetrievalItem]:
    """统一对外入口，上层直接调用，一键切换基线/RRF融合 / RRF+Rerank"""
    if not ENABLE_DEEPTUTOR_HYBRID:
        # 基线模式：纯向量，用来测原来的指标
        return await original_vector_retrieve(query, scopes, limit)

    # DeepTutor混合检索模式：向量 + BM25 RRF融合
    # 重点：粗召回拿更多候选，留给rerank筛选
    candidate_num = limit * RECALL_CANDIDATE_MULTIPLE
    vec_res, bm25_res = await asyncio.gather(
        original_vector_retrieve(query, scopes, candidate_num),
        bm25_retrieve(query, scopes, candidate_num)
    )
    fused = rrf_fuse(vec_res, bm25_res, RRF_K)

    # 追加重排模块（提升F1核心）
    if ENABLE_RERANK:
        fused = cross_encoder_rerank(query, fused)

    return fused[:limit]

# 预热入口（和原有项目对齐）
async def warmup_retrieval():
    logger.info("Start warmup retrieval module")
    # 原有预热逻辑，sqlite、重排加载
    logging.getLogger(__name__).info("旧教材索引已退役，跳过旧检索预热")
    from knowledge.local_rag.rerank import warm_rerank_api
    await warm_rerank_api()
