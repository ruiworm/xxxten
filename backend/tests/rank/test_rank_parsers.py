# -*- coding: utf-8 -*-
"""榜单解析与源配置的单元测试（不联网）。"""

from __future__ import annotations

import pytest

from app.rank.fanqie_font import count_pua_chars, decode_fanqie_text
from app.rank.fetchers import (
    RankFetchError,
    parse_chinese_number,
    parse_fanqie_html,
    parse_qidian_html,
    parse_qimao_json,
)
from app.rank.sources import SOURCES, get_source, sources_for_site


class TestFanqieFont:
    def test_known_codepoints_decode_to_chinese(self) -> None:
        # 0xE521→我、0xE52A→不、0xE41E→是
        assert decode_fanqie_text("\ue521\ue52a\ue41e") == "我不是"

    def test_unknown_and_plain_chars_kept(self) -> None:
        text = "abc\ue521\ue000"
        assert decode_fanqie_text(text) == "abc我\ue000"

    def test_count_pua_chars(self) -> None:
        assert count_pua_chars("我\ue000\ue001") == 2
        assert count_pua_chars("正常文字") == 0


class TestParseNumbers:
    @pytest.mark.parametrize(
        ("raw", "expected"),
        [
            ("170.6万", 1_706_000),
            ("在读：1.2亿", 120_000_000),
            ("8532", 8532),
            ("-", 0),
            ("", 0),
        ],
    )
    def test_parse_chinese_number(self, raw: str, expected: int) -> None:
        assert parse_chinese_number(raw) == expected


_FANQIE_HTML = """
<html><body>
<div class="muye-rank-wrap">
  <header class="muye-rank-wrap-header">
    <div><h1>\ue521\ue52a</h1><p>统计时间截止至<!-- -->12-03 24:00</p></div>
  </header>
  <div class="muye-rank-book-list">
    <div class="rank-book-item">
      <div class="book-item-index"><h1>01</h1><p class="up">2</p></div>
      <div class="book-cover"><img class="book-cover-img " src="//p1.example.com/novel-pic/a.jpg"/></div>
      <div class="book-item-text">
        <div class="title"><a href="/page/7276384138653862966" class="font-x">\ue521\ue52a\ue41e戏\ue522</a></div>
        <div class="author"><a href="/author-page/1"><span class="font-x">\ue6b6\ue7b1\ue780</span></a></div>
        <div class="desc abstract font-x">简介\ue521</div>
        <div class="book-item-footer">
          <span class="book-item-footer-status">已完结</span>
          <span class="book-item-count">在读：<!-- -->170.6万</span>
          <span class="book-item-footer-last"><a class="chapter" href="/reader/1">最近更新：<!-- -->完本感言。</a></span>
          <span class="book-item-footer-time">2026-04-29 19:27</span>
        </div>
      </div>
    </div>
    <div class="rank-book-item">
      <div class="book-item-index"><h1>02</h1><p>-</p></div>
      <div class="title"><a href="/page/2" class="font-x">序列：\ue46d\ue522\ue4c4</a></div>
      <div class="author"><a href="/author-page/2"><span class="font-x">\ue5f6\ue548</span></a></div>
      <div class="book-item-count">在读：<!-- -->8.3万</div>
    </div>
  </div>
</div>
</body></html>
"""


class TestParseFanqie:
    def test_extracts_items(self) -> None:
        source = get_source("fanqie:1_2_1014")
        assert source is not None
        parsed = parse_fanqie_html(_FANQIE_HTML, source)
        assert len(parsed.items) == 2
        first = parsed.items[0]
        assert first.rank_no == 1
        assert first.book_title == "我不是戏神"
        assert first.book_url.endswith("/page/7276384138653862966")
        assert first.book_id == "7276384138653862966"
        assert first.metric_value == 1_706_000
        assert first.metric_text == "170.6万"
        assert first.rank_change == 2
        assert first.status_text == "已完结"
        assert first.last_chapter_title == "完本感言。"
        assert first.last_update_text == "2026-04-29 19:27"
        assert first.category_name == "都市高武"
        assert parsed.cutoff_text == "统计时间截止至12-03 24:00"

    def test_second_item_has_no_change(self) -> None:
        source = get_source("fanqie:1_2_1014")
        assert source is not None
        parsed = parse_fanqie_html(_FANQIE_HTML, source)
        assert parsed.items[1].rank_change == 0

    def test_empty_page_raises(self) -> None:
        source = get_source("fanqie:1_2_1014")
        assert source is not None
        with pytest.raises(RankFetchError, match="没有解析到榜单条目"):
            parse_fanqie_html("<html></html>", source)

    def test_garbled_titles_raise(self) -> None:
        # 字体表失效时书名全是私用区字符，必须拒绝入库而不是写乱码
        garbled = """
        <div class="rank-book-item"><div class="title"><a href="/page/1">\ue900\ue901\ue902</a></div></div>
        <div class="rank-book-item"><div class="title"><a href="/page/2">\ue903\ue904\ue905</a></div></div>
        <div class="rank-book-item"><div class="title"><a href="/page/3">\ue906\ue907\ue908</a></div></div>
        """
        source = get_source("fanqie:1_2_1014")
        assert source is not None
        with pytest.raises(RankFetchError, match="字体解码失败"):
            parse_fanqie_html(garbled, source)


_QIMAO_JSON = {
    "data": {
        "table_data": [
            {
                "book_id": "195958",
                "title": "盖世神医",
                "book_url": "https://www.qimao.com/shuku/195958/",
                "author": "狐颜乱语",
                "image_link": "https://img.example.com/1.jpg",
                "intro": "简介",
                "is_over": "0",
                "number": "120.0",
                "unit": "万",
                "index_change": "1",
                "surge_rank": "3",
                "category1_name": "都市",
                "category2_name": "都市高武",
                "latest_chapter_title": "第1章",
                "update_time": "12-03 10:00",
            },
            {
                "book_id": "2",
                "title": "无链接书",
                "author": "作者乙",
                "number": "8532",
                "unit": "",
                "index_change": "-1",
                "surge_rank": "1",
                "is_over": "1",
            },
            {"book_id": "", "title": "", "book_url": ""},
        ]
    }
}


class TestParseQimao:
    def test_maps_fields(self) -> None:
        source = get_source("qimao:male:hot")
        assert source is not None
        items = parse_qimao_json(_QIMAO_JSON, source)
        assert len(items) == 2
        first = items[0]
        assert first.rank_no == 1
        assert first.book_title == "盖世神医"
        assert first.metric_value == 1_200_000
        assert first.metric_text == "120.0万"
        assert first.rank_change == 3
        assert first.category_name == "都市/都市高武"
        assert first.status_text == "连载中"

    def test_negative_change_and_fallback_url(self) -> None:
        source = get_source("qimao:male:hot")
        assert source is not None
        items = parse_qimao_json(_QIMAO_JSON, source)
        second = items[1]
        assert second.rank_change == -1
        assert second.metric_value == 8532
        assert second.status_text == "已完结"
        assert second.book_url == "https://www.qimao.com/shuku/2/"

    def test_empty_payload(self) -> None:
        source = get_source("qimao:male:hot")
        assert source is not None
        assert parse_qimao_json({}, source) == []
        assert parse_qimao_json({"data": {"table_data": []}}, source) == []


_QIDIAN_HTML = """
<html><body><div class="y-list__content">
<div class="y-list__item" data-index="0"><!--[--><a href="//m.qidian.com/book/1035420986/"
 title="玄鉴仙族最新章节在线阅读" class="_bookItem_1i1u2_93"><img
 src="https://imgservices-1252317822.image.myqcloud.com/coco/s06272023/b412ecf2.e7k0cq.png"
 data-src="//bookcover.yuewen.com/qdbimg/349573/1035420986/180" alt="玄鉴仙族在线阅读"><div
 class="_bookItemRight_1i1u2_98"><div class="_topTitle_1i1u2_157"><div
 class="_ranking_1i1u2_264 _front_1i1u2_313">1</div><h2 class="_title_1i1u2_355"
 title="月票榜第1位">玄鉴仙族</h2><div><div class="_bookTitleR_1i1u2_162">2.29万月票</div></div></div><p
 class="_bookDesc_1i1u2_103">陆江仙熬夜猝死，残魂却附在了一面满是裂痕的青灰色铜镜上。</p><p
 class="_subTitle_1i1u2_406">季越人 <em>·</em> 仙侠 <em>·</em> 660.95万字</p></div></a><!--]--></div>
<div class="y-list__item" data-index="1"><!--[--><a href="//m.qidian.com/book/1051645440/"
 title="武斗神苍最新章节在线阅读" class="_bookItem_1i1u2_93"><img
 data-src="//bookcover.yuewen.com/qdbimg/349573/1051645440/180" alt="武斗神苍在线阅读"><div
 class="_bookItemRight_1i1u2_98"><div class="_topTitle_1i1u2_157"><div
 class="_ranking_1i1u2_264 _front_1i1u2_313">2</div><h2 class="_title_1i1u2_355 _bigTitle_1i1u2_402"
 title="新书榜第2位">武斗神苍</h2><!----></div><p class="_bookDesc_1i1u2_103">武道世界。</p><p
 class="_subTitle_1i1u2_406">逐梦唐刀 <em>·</em> 玄幻 <em>·</em> 7.8万字</p></div></a><!--]--></div>
</div></body></html>
"""


class TestParseQidian:
    def test_maps_fields(self) -> None:
        source = get_source("qidian:yuepiao:-1")
        assert source is not None
        rank = parse_qidian_html(_QIDIAN_HTML, source)
        assert len(rank.items) == 2
        first = rank.items[0]
        assert first.rank_no == 1
        assert first.book_title == "玄鉴仙族"
        assert first.author_name == "季越人"
        assert first.category_name == "仙侠"
        assert first.metric_name == "月票"
        assert first.metric_text == "2.29万月票"
        assert first.metric_value == 22_900
        assert first.book_id == "1035420986"
        assert first.book_url == "https://m.qidian.com/book/1035420986/"
        assert first.cover_url == "https://bookcover.yuewen.com/qdbimg/349573/1035420986/180"

    def test_falls_back_to_word_count_without_metric(self) -> None:
        source = get_source("qidian:newbook:-1")
        assert source is not None
        second = parse_qidian_html(_QIDIAN_HTML, source).items[1]
        assert second.metric_name == "字数"
        assert second.metric_text == "7.8万字"
        assert second.metric_value == 78_000

    def test_empty_html_raises(self) -> None:
        source = get_source("qidian:yuepiao:-1")
        assert source is not None
        with pytest.raises(RankFetchError):
            parse_qidian_html("<html><body>probe</body></html>", source)


class TestSources:
    def test_keys_unique(self) -> None:
        keys = [source.key for source in SOURCES]
        assert len(keys) == len(set(keys))

    def test_fanqie_has_read_and_new_per_category(self) -> None:
        fanqie = sources_for_site("fanqie")
        assert len(fanqie) == 74
        assert {source.rank_type for source in fanqie} == {"read", "new"}

    def test_qimao_sources(self) -> None:
        qimao = sources_for_site("qimao")
        assert len(qimao) == 5
        assert all(source.max_pages == 5 for source in qimao)

    def test_qidian_sources(self) -> None:
        qidian = sources_for_site("qidian")
        assert len(qidian) == 60
        assert {source.rank_type for source in qidian} == {
            "yuepiao",
            "hotsales",
            "newbook",
            "readindex",
        }
        assert all(source.url.startswith("https://m.qidian.com/rank/") for source in qidian)
        assert all(source.enabled for source in qidian)

    def test_qidian_source_url_shape(self) -> None:
        source = get_source("qidian:yuepiao:21")
        assert source is not None
        assert source.url == "https://m.qidian.com/rank/yuepiao/catid21/"
        assert source.category == "玄幻"
