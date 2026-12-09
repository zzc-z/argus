"""BE-21：同一句里另有角标被支撑时，去掉那个不被支撑的角标。"""

from app.services.faithfulness import FaithfulnessReport, Unsupported
from app.services.prune import prune_redundant_markers


def _report(
    unsupported: list[Unsupported],
    supported: set[tuple[int, int]],
    *,
    skipped: bool = False,
) -> FaithfulnessReport:
    return FaithfulnessReport(
        checked=len(unsupported) + len(supported),
        supported=len(supported),
        unsupported=unsupported,
        missing=[],
        skipped=skipped,
        supported_keys=frozenset(supported),
    )


def test_unsupported_marker_next_to_a_supported_one_is_removed() -> None:
    text = "迭代扫描会继续往下扫[12][20]。下一句。"
    report = _report(
        [Unsupported(20, 0, "迭代扫描会继续往下扫[12][20]", "CHANGELOG 只写了一行")], {(12, 0)}
    )

    new_text, new_report = prune_redundant_markers(text, report)

    assert new_text == "迭代扫描会继续往下扫[12]。下一句。"
    assert new_report.unsupported == []
    assert new_report.checked == 1
    assert new_report.supported == 1


def test_sentence_without_any_supported_marker_is_left_alone() -> None:
    """整句都没依据：那是句子本身的问题，保留存疑给用户判断。"""
    text = "这句话说多了[1][2]。"
    unsupported = [
        Unsupported(1, 0, "这句话说多了[1][2]", "理由一"),
        Unsupported(2, 0, "这句话说多了[1][2]", "理由二"),
    ]
    report = _report(unsupported, set())

    new_text, new_report = prune_redundant_markers(text, report)

    assert new_text == text
    assert new_report == report


def test_only_the_unsupported_occurrence_is_removed() -> None:
    """同一个 [2] 在两句里：第一句不被支撑（同句有 [1] 支撑）、第二句被支撑——只删第一句那个。"""
    text = "甲说法[1][2]。乙说法[2]。"
    report = _report([Unsupported(2, 0, "甲说法[1][2]", "理由")], {(1, 0), (2, 1)})

    new_text, _ = prune_redundant_markers(text, report)

    assert new_text == "甲说法[1]。乙说法[2]。"


def test_numeric_channel_hits_are_kept() -> None:
    """数字通道判出的是内容错，不是角标挂多了。"""
    text = "晶体管 92.2 亿个[1][2]。"
    report = _report(
        [Unsupported(2, 0, "晶体管 92.2 亿个[1][2]", "数字不一致", channel="numeric")],
        {(1, 0)},
    )

    new_text, new_report = prune_redundant_markers(text, report)

    assert new_text == text
    assert new_report == report


def test_combined_marker_keeps_the_supported_number() -> None:
    text = "两个来源都提到[1,2]。"
    report = _report([Unsupported(2, 0, "两个来源都提到[1,2]", "理由")], {(1, 0)})

    new_text, _ = prune_redundant_markers(text, report)

    assert new_text == "两个来源都提到[1]。"


def test_markers_after_full_stop() -> None:
    """模型常写「……迁移。[1][2]」——角标在句号后面，同样要能剪。"""
    text = "量级上来再迁移。[1][2]\n\n下一段[3]。"
    report = _report([Unsupported(2, 0, "量级上来再迁移。[1][2]", "理由")], {(1, 0), (3, 0)})

    new_text, _ = prune_redundant_markers(text, report)

    assert new_text == "量级上来再迁移。[1]\n\n下一段[3]。"


def test_remaining_entry_points_at_the_rewritten_sentence() -> None:
    """同句还留着一条数字通道的存疑：它的 sentence 要换成剪过之后的句子——前端靠它定位。"""
    text = "结论[1][2][3]。"
    report = _report(
        [
            Unsupported(2, 0, "结论[1][2][3]", "说多了"),
            Unsupported(3, 0, "结论[1][2][3]", "数字不一致", channel="numeric"),
        ],
        {(1, 0)},
    )

    new_text, new_report = prune_redundant_markers(text, report)

    assert new_text == "结论[1][3]。"
    assert [(u.footnote, u.sentence) for u in new_report.unsupported] == [(3, "结论[1][3]")]
    assert new_report.checked == 2


def test_skipped_report_is_untouched() -> None:
    report = _report([], set(), skipped=True)
    assert prune_redundant_markers("正文[1]。", report) == ("正文[1]。", report)


def test_same_number_twice_in_one_sentence_realigns_the_kept_one() -> None:
    """同一句里 [2] 出现两次：第一次被剪，第二次（数字通道）留下——留下的要对齐到新位置。"""
    text = "前半句[1][2]，后半句[2]。"
    report = _report(
        [
            Unsupported(2, 0, "前半句[1][2]，后半句[2]", "说多了"),
            Unsupported(2, 1, "前半句[1][2]，后半句[2]", "数字不一致", channel="numeric"),
        ],
        {(1, 0)},
    )

    new_text, new_report = prune_redundant_markers(text, report)

    assert new_text == "前半句[1]，后半句[2]。"
    assert [(u.footnote, u.variant, u.sentence) for u in new_report.unsupported] == [
        (2, 0, "前半句[1]，后半句[2]")
    ]
