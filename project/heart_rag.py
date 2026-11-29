"""宿主教材检索工具：覆盖原生 rag/kb_files，复用宿主索引与页码定位。
原生 KB 期望 LlamaIndex/LightRAG 工作目录，宿主索引是自研 sqlite。
这里用原生工具协议 + 宿主已建索引，避免重建第二份索引。
参考 DeepTutor retrievers.py：RRF倒数排序融合、BM25零分过滤、scope范围检索
"""
from __future__ import annotations
import asyncio
import logging
from typing import List, Dict, Optional, Any
from dataclasses import dataclass

# ========== 开关，控制是否启用 DeepTutor 混合检索（RRF=BM25+向量） ==========
ENABLE_DEEPTUTOR_HYBRID = True
RRF_K = 60
# =====================================================================

logger = logging.getLogger(__name__)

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

async def retrieve_tool(query: str, scopes: List[str], limit: int) -> List[RetrievalItem]:
    """统一对外入口，上层直接调用，一键切换基线/混合检索"""
    if not ENABLE_DEEPTUTOR_HYBRID:
        # 基线模式：纯向量，用来测原来的指标
        return await original_vector_retrieve(query, scopes, limit)

    # DeepTutor混合检索模式：向量 + BM25 RRF融合
    vec_res, bm25_res = await asyncio.gather(
        original_vector_retrieve(query, scopes, limit),
        bm25_retrieve(query, scopes, limit)
    )
    fused = rrf_fuse(vec_res, bm25_res, RRF_K)
    return fused[:limit]

# 预热入口（和原有项目对齐）
async def warmup_retrieval():
    logger.info("Start warmup retrieval module")
    # 原有预热逻辑，sqlite、重排加载
    import logging
    logging.getLogger(__name__).info("旧教材索引已退役，跳过旧检索预热")
    from knowledge.local_rag.rerank import warm_rerank_api
    await warm_rerank_api()
