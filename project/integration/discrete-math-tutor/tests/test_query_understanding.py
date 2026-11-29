import unittest
from pathlib import Path

from knowledge.query_understanding import understand


DISCRETE_INDEX = (
    Path(__file__).resolve().parents[1] / "knowledge/rag_index_v2.sqlite3"
)


class QueryUnderstandingTests(unittest.TestCase):
    def assert_resolves(self, question: str, expected: str):
        result = understand(question, index_path=DISCRETE_INDEX)
        titles = [candidate.title for candidate in result.candidates]
        self.assertTrue(any(expected in title for title in titles), titles)
        self.assertIn("教材结构候选", result.retrieval_query)

    def test_named_concepts_resolve_to_specific_sections(self):
        cases = (
            ("一个集合的幂集由哪些集合组成？", "幂集运算"),
            ("图中的一个顶点的度是怎样定义的？", "结点的度"),
            ("二分图的顶点集合具有什么特点？", "二分图的基本概念"),
            ("一个关系成为等价关系必须满足哪些性质？", "等价关系与等价类"),
            ("函数 f:A→B 什么时候是满射？", "单射的、满射的和双射"),
            ("两个有限集合的包含排斥公式怎么写？", "包含排斥原理"),
            ("主析取范式由哪一类项组成？", "主析取范式与主合取范式"),
            ("量词的辖域在谓词公式中指什么范围？", "量词及其辖域"),
            ("一棵有 n 个顶点的树有多少条边？", "树的基本概念"),
        )
        for question, expected in cases:
            with self.subTest(question=question):
                self.assert_resolves(question, expected)

    def test_unseen_paraphrase_does_not_invent_a_section(self):
        result = understand("股票市场明天会涨吗？", index_path=DISCRETE_INDEX)
        self.assertEqual(result.candidates, ())
        self.assertEqual(result.retrieval_query, "股票市场明天会涨吗？")

    def test_textbook_concept_inference_handles_missing_title_words(self):
        subset_count = understand(
            "含三个元素的集合一共有多少个子集？",
            index_path=DISCRETE_INDEX,
        )
        self.assertIn("幂集", subset_count.related_concepts)
        self.assertIn("幂集运算", subset_count.candidates[0].title)

        contradiction = understand(
            "那矛盾式对任何指派都取什么真值？",
            index_path=DISCRETE_INDEX,
        )
        self.assertIn("重言式", contradiction.related_concepts)
        self.assertIn("重言式", contradiction.candidates[0].title)

    def test_plain_combination_is_not_confused_with_multisets(self):
        result = understand(
            "从 n 个不同元素中取 r 个的组合数公式是什么？",
            index_path=DISCRETE_INDEX,
        )
        self.assertIn("组合的计数", result.candidates[0].title)
        self.assertNotIn("重集", result.candidates[0].title)

    def test_new_expressions_bind_to_canonical_textbook_terms(self):
        cases = {
            "选取若干成员时不计先后次序，对应哪类计数？": "组合",
            "一个公式在所有赋值下都真，它在教材里叫什么？": "重言式",
            "若图的所有边都横跨两个互不相交的顶点组，这是什么图？": "二分图",
            "连通图中删去一些边后仍连通且无圈，得到什么？": "生成树",
            "析取子句是什么？": "析取范式",
        }
        for question, concept in cases.items():
            with self.subTest(question=question):
                self.assertIn(
                    concept,
                    understand(question, index_path=DISCRETE_INDEX).related_concepts,
                )

    def test_psychology_subsection_heading_resolves_to_textbook_location(self):
        from knowledge.course_config import PSYCHOLOGY, PSYCHOLOGY_DIR

        if not PSYCHOLOGY:
            self.skipTest("当前环境不是心理学教材")
        index = PSYCHOLOGY_DIR / "rag_index.sqlite3"
        if not index.is_file():
            self.skipTest("心理学教材索引不存在")
        result = understand("什么是演绎推理", index_path=index)
        self.assertTrue(result.candidates, result)
        self.assertEqual(
            (result.candidates[0].chapter_id, result.candidates[0].section_id),
            (1, 3),
        )

    def test_ambiguous_or_empty_question_requests_a_specific_object(self):
        result = understand("为什么会这样？")
        self.assertTrue(result.needs_clarification)
        self.assertIn("具体名称", result.clarification)


if __name__ == "__main__":
    unittest.main()
