"""在独立进程内启动仓库中的完整上游后端。"""
from __future__ import annotations

import argparse
import asyncio
import os
from pathlib import Path
import sys
import time

HOST_ROOT = Path(__file__).resolve().parents[2]
VENDOR_ROOT = HOST_ROOT.parents[1] / "vendor" / "DeepTutor"
DEFAULT_HOME = HOST_ROOT / ".runtime" / "deeptutor"


def prepare(home: Path, port: int, *, chdir: bool = True) -> None:
    if not 1 <= port <= 65535:
        raise ValueError("端口必须在 1 到 65535 之间")
    if not (VENDOR_ROOT / "UPSTREAM_SNAPSHOT.json").is_file():
        raise ValueError("尚未迁入 DeepTutor 固定源码")
    home = home.resolve()
    if home.is_relative_to(VENDOR_ROOT.resolve()):
        raise ValueError("运行数据必须位于源码副本之外")
    home.mkdir(parents=True, exist_ok=True)
    os.environ["DEEPTUTOR_HOME"] = str(home)
    os.environ["BACKEND_PORT"] = str(port)
    os.environ.setdefault("DEEPTUTOR_VERSION_CHECK_ENABLED", "false")
    os.environ.setdefault("DEEPTUTOR_SANDBOX_ALLOW_SUBPROCESS", "false")
    sys.path.insert(0, str(VENDOR_ROOT))
    if chdir:
        os.chdir(home)


def use_cpu_inference_when_needed() -> None:
    """worker 通常装 CPU 版 onnxruntime；从宿主继承的 CUDA 设备必须显式降级。"""
    try:
        import onnxruntime as ort
    except ImportError:
        return
    if "CUDAExecutionProvider" in ort.get_available_providers():
        return
    os.environ["RAG_EMBED_DEVICE"] = "cpu"
    os.environ["RAG_RERANK_DEVICE"] = "cpu"


def build_app(home: Path, port: int, *, chdir: bool = True):
    """装配原生运行时；独立进程与单进程后端共用同一装配路径。"""
    if str(HOST_ROOT) not in sys.path:
        sys.path.insert(0, str(HOST_ROOT))
    from knowledge.startup_trace import current
    trace = current()
    began = time.perf_counter()
    trace.record('worker.entry', parent='worker', seconds=0)
    from dotenv import load_dotenv
    load_dotenv(HOST_ROOT / ".env", override=False)
    prepare(Path(home).resolve(), port, chdir=chdir)
    use_cpu_inference_when_needed()
    import deeptutor
    trace.record('worker.vendor_import', parent='worker', seconds=time.perf_counter() - began)
    if not Path(deeptutor.__file__).resolve().is_relative_to(VENDOR_ROOT.resolve()):
        raise RuntimeError("加载到仓库外的 DeepTutor，停止启动")
    import uvicorn
    from deeptutor.runtime.mode import RunMode, set_mode
    set_mode(RunMode.SERVER)
    from deeptutor.api.main import app
    trace.record('worker.app_import', parent='worker', seconds=time.perf_counter() - began)
    # worker 按文件路径启动；宿主目录只用于加载适配层，上游仍来自固定副本。
    sys.path.insert(0, str(HOST_ROOT))
    from integrations.deeptutor.wsl_sandbox import install as install_wsl_sandbox
    install_wsl_sandbox()
    from integrations.deeptutor.boundary import HostBridgeBoundary
    from integrations.deeptutor.session_bridge import install_session_bridge
    from integrations.deeptutor.turn_bridge import install_turn_bridge
    from integrations.deeptutor.generation_bridge import install_generation_bridge
    from integrations.deeptutor.agentic_bridge import install_agentic_bridge
    from integrations.deeptutor.heart_model_api import install_heart_model
    from integrations.deeptutor.heart_memory_api import install_heart_memory
    from integrations.deeptutor.knowledge_bridge import install_knowledge_bridge
    sessions = install_session_bridge(app, home)
    install_turn_bridge(app, sessions)
    install_generation_bridge(app)
    install_agentic_bridge(app)
    install_heart_model(app, home)
    from integrations.deeptutor.legacy_reader_api import install_legacy_reader
    install_legacy_reader(app)
    from integrations.deeptutor.catalog_binding import install_catalog_binding
    install_catalog_binding()
    from integrations.deeptutor.heart_rag import install_heart_tools
    from integrations.deeptutor.tool_policy import install_tool_policy
    install_heart_tools()
    install_tool_policy()
    from integrations.deeptutor.assessment_worker import install_assessment_worker
    install_assessment_worker(app)
    install_heart_memory(app)
    from integrations.deeptutor.yijing_api import install_yijing
    install_yijing(app)
    from integrations.deeptutor.attachment_retention import install as install_attachment_retention
    install_attachment_retention(app)
    install_knowledge_bridge(app, home)
    if os.getenv('DEEPTUTOR_NATIVE_ENABLED', '1') == '1':
        from integrations.deeptutor.native_bridge import install_native_bridge
        install_native_bridge(app, sessions)
        from integrations.deeptutor.heart_rag import warm_retrieval
        with trace.timed('worker.warm_retrieval', parent='worker'):
            warm_retrieval()
    from integrations.deeptutor.warmup import install_worker_warmup, warm_worker
    with trace.timed('worker.warm_worker', parent='worker'):
        warm_worker()
    install_worker_warmup(app)
    app.add_middleware(HostBridgeBoundary)
    trace.record('worker.app_ready', parent='worker', seconds=time.perf_counter() - began)
    return app


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=18001)
    parser.add_argument("--home", type=Path, default=DEFAULT_HOME)
    args = parser.parse_args()
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())
    began = time.perf_counter()
    app = build_app(args.home, args.port)
    from knowledge.startup_trace import current
    current().record('worker.ready_to_listen', parent='worker', seconds=time.perf_counter() - began)
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=args.port,
                proxy_headers=False, access_log=False)


if __name__ == "__main__":
    main()
