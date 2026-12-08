import json
import os.path
import time
import typing
import requests
from ascript.ios.developer.api import oc, utils, sp_utils
from ascript.ios.wdapy import AppiumClient


class HIDModeClient:
    """HID模式下的代理客户端，调用WDA操作时抛出明确异常"""

    def __getattr__(self, name):
        raise RuntimeError(
            f"HID模式不支持 WDA 操作: client.{name}()\n"
            f"请使用 HID 模式兼容的 API，或切换到 WDA 模式"
        )

    def __bool__(self):
        return False


def _is_hid_mode():
    try:
        from rubicon.objc import ObjCClass
        NSUserDefaults = ObjCClass("NSUserDefaults")
        defaults = NSUserDefaults.standardUserDefaults
        return defaults.integerForKey_("kASRunModeKey") == 1
    except Exception:
        return False


if _is_hid_mode():
    client = HIDModeClient()
else:
    client = AppiumClient()


class R:

    @staticmethod
    def home():
        return utils.home_dir

    @staticmethod
    def root():
        return utils.r_root

    @staticmethod
    def name():
        return utils.r_name

    def __init__(self):
        pass

    @staticmethod
    def _make_path(base_dir, *child_paths):
        if not child_paths:
            return base_dir
        results = []
        for p in child_paths:
            results.append(os.path.join(base_dir, str(p).lstrip("/")))
        return results[0] if len(results) == 1 else results

    @staticmethod
    def res(*child_paths):
        return R._make_path(os.path.join(R.root(), "res"), *child_paths)

    @staticmethod
    def img(*child_paths):
        return R._make_path(os.path.join(R.root(), "res", "img"), *child_paths)

    @staticmethod
    def ui(*child_paths):
        return R._make_path(os.path.join(R.root(), "res", "ui"), *child_paths)

    @staticmethod
    def rel(path: str = __file__, rel_path: str = None):
        if not os.path.isdir(path):
            path = os.path.dirname(path)

        real_path = os.path.join(path, rel_path)
        real_path = os.path.normpath(real_path)

        return real_path

    @staticmethod
    def assets(file_name: str):
        return os.path.join(utils.assets_space, file_name)


def info():
    return client.info


def get_uuid():
    return oc.getDeviceId()


def get_ios_version():
    return oc.getSystemVersion()


def get_ip_address():
    return oc.getIpAddress()


def exit():
    requests.get("http://127.0.0.1:9096/api/module/stop")
    # api_module_stop()


def reboot():
    print("未实现")



# 内置常用 App 名称 → bundle_id(仅按名启动用;iOS 沙盒禁 App 枚举,只能内置;scheme 启动走 daemon 无需此表)
_BUILTIN_NAME_TO_BID = {
    # === 中国区 - 社交通讯 ===
    "微信": "com.tencent.xin",
    "QQ": "com.tencent.mqq",
    "微博": "com.sina.weibo",
    "钉钉": "com.laiwang.DingTalk",
    "企业微信": "com.tencent.wework",
    "飞书": "com.ss.iphone.lark",
    "陌陌": "com.wemomo.momoappdemo1",
    "Soul": "cn.soulapp.ios",
    "探探": "com.p1.mobile.putong",

    "TIM": "com.tencent.tim",
    "QQ邮箱": "com.tencent.qqmail",
    "YY": "com.duowan.yy4iphone",
    "Blued": "com.soft.blued",
    "脉脉": "com.taou.maimai",
    "Boss直聘": "com.kanzhun.zhipin",
    "智联招聘": "com.zhaopin.ZL",
    "前程无忧": "com.51jobs.51jobapp",
    "领英": "com.linkedin.LinkedIn",
    "LinkedIn": "com.linkedin.LinkedIn",

    # === 中国区 - 支付/金融 ===
    "支付宝": "com.alipay.iphoneclient",
    "云闪付": "com.unionpay.chsp",
    "招商银行": "cmb.pb",
    "工商银行": "com.icbc.iphoneclient",
    "建设银行": "com.chinamworld.bocmbci",
    "农业银行": "com.abchina.abc.iphone",
    "中国银行": "com.chinamworld.bocmbciphone",
    "交通银行": "com.bankcomm.BankOfCommunication",
    "民生银行": "com.cmbc.cn",
    "浦发银行": "com.spdb.SPDBPersonalBank",
    "中信银行": "com.ecitic.bank.mobile.zxyh",
    "平安银行": "com.pingan.paces.bank",
    "京东金融": "com.jd.jinrong",
    "蚂蚁财富": "com.alipay.iphoneclient.wallet",
    "东方财富": "com.eastmoney.iphone",
    "同花顺": "com.hexin.tonghuashun",
    "雪球": "com.xueqiu.android",

    # === 中国区 - 电商/购物 ===
    "淘宝": "com.taobao.taobao4iphone",
    "京东": "com.360buy.jdmobile",
    "拼多多": "com.xunmeng.pinduoduo",
    "闲鱼": "com.taobao.fleamarket",
    "得物": "com.shizhuang.duapp",
    "唯品会": "com.vipshop.iphone",
    "小红书": "com.xingin.discover",
    "天猫": "com.taobao.tmall",
    "苏宁易购": "com.suning.SuningEBuy",
    "1688": "com.alibaba.wireless",

    # === 中国区 - 短视频/直播 ===
    "抖音": "com.ss.iphone.ugc.Aweme",
    "快手": "com.jiangjia.Juni",
    "抖音极速版": "com.ss.iphone.ugc.Aweme.lite",
    "快手极速版": "com.kuaishou.nebula",
    "西瓜视频": "com.ss.iphone.article.Video",
    "花椒直播": "com.huajiao.seeding",
    "虎牙直播": "com.duowan.kiwi",
    "斗鱼直播": "tv.douyu.live",

    # === 中国区 - 视频 ===
    "腾讯视频": "com.tencent.live4iphone",
    "爱奇艺": "com.qiyi.iphone",
    "优酷": "com.youku.YouKu",
    "芒果TV": "com.hunantv.imgotv",
    "哔哩哔哩": "tv.danmaku.bilianime",
    "搜狐视频": "com.sohu.SohuVideo",

    # === 中国区 - 音乐/音频 ===
    "网易云音乐": "com.netease.cloudmusic",
    "QQ音乐": "com.tencent.QQMusic",
    "酷狗音乐": "com.kugou.kugou",
    "酷我音乐": "cn.kuwo.kwmusic.kwmusicForKw498",
    "喜马拉雅": "com.gemd.iting",
    "荔枝FM": "com.yibasan.FM",
    "汽水音乐": "com.ss.iphone.ugc.AwemMusic",

    # === 中国区 - 出行/地图 ===
    "高德地图": "com.autonavi.amap",
    "百度地图": "com.baidu.map",
    "腾讯地图": "com.tencent.map",
    "滴滴出行": "com.xiaojukeji.didi",
    "哈啰出行": "com.jingyao.Hellobike",
    "曹操出行": "com.caocaokeji.passenger",
    "T3出行": "com.t3go.passenger",
    "花小猪": "com.huaxiaozhu.rider",
    "如祺出行": "com.ruqi.passenger",
    "享道出行": "com.saicmobility.passenger",
    "神州专车": "com.shenzhou.pro",
    "聚的出行": "com.judi.passenger",
    "铁路12306": "com.MobileTicket",
    "携程旅行": "ctrip.com",
    "去哪儿": "com.qunar.iphoneclient8",
    "飞猪": "com.taobao.trip",

    # === 中国区 - 外卖/生活 ===
    "美团": "com.meituan.imeituan",
    "饿了么": "me.ele.ios.eleme",
    "大众点评": "com.dianping.dpscope",
    "美团外卖": "com.meituan.takeaway",
    "盒马": "com.taobao.hmfresh",
    "叮咚买菜": "com.dingdong.buyer",
    "朴朴超市": "com.pupumall.client",
    "每日优鲜": "com.missfresh.client",
    "瑞幸咖啡": "com.luckin.coffee",
    "星巴克": "com.starbucks.cn",
    "麦当劳": "com.mcdonalds.mobileapp.china",
    "肯德基": "com.yumchina.kfc",
    "必胜客": "com.yumchina.pizzahut",

    # === 中国区 - 新闻/阅读 ===
    "今日头条": "com.ss.iphone.article.News",
    "百度": "com.baidu.BaiduMobile",
    "知乎": "com.zhihu.ios",
    "豆瓣": "com.douban.frodo",
    "网易新闻": "com.netease.news",
    "腾讯新闻": "com.tencent.info",
    "微信读书": "com.tencent.weread",
    "番茄小说": "com.dragon.read",

    # === 中国区 - 工具 ===
    "WPS": "cn.wps.moffice",
    "百度网盘": "com.baidu.netdisk",
    "夸克": "com.quark.browser",
    "UC浏览器": "com.ucweb.iphone.newua",
    "墨迹天气": "com.moji.MojiWeather",
    "中国移动": "com.chinamobile.CMCCMainClient",
    "中国联通": "com.chinaunicom.ChinaUnicom",
    "中国电信": "com.ct.client",

    # === 中国区 - 游戏 ===
    "王者荣耀": "com.tencent.smoba",
    "和平精英": "com.tencent.ig",
    "原神": "com.miHoYo.GenshinImpact",

    # === 苹果系统 App ===
    "Safari": "com.apple.mobilesafari",
    "设置": "com.apple.Preferences",
    "Settings": "com.apple.Preferences",
    "相机": "com.apple.camera",
    "Camera": "com.apple.camera",
    "照片": "com.apple.mobileslideshow",
    "Photos": "com.apple.mobileslideshow",
    "备忘录": "com.apple.mobilenotes",
    "Notes": "com.apple.mobilenotes",
    "App Store": "com.apple.AppStore",
    "邮件": "com.apple.mobilemail",
    "Mail": "com.apple.mobilemail",
    "电话": "com.apple.mobilephone",
    "Phone": "com.apple.mobilephone",
    "短信": "com.apple.MobileSMS",
    "Messages": "com.apple.MobileSMS",
    "地图": "com.apple.Maps",
    "Maps": "com.apple.Maps",
    "日历": "com.apple.mobilecal",
    "Calendar": "com.apple.mobilecal",
    "时钟": "com.apple.mobiletimer",
    "Clock": "com.apple.mobiletimer",
    "健康": "com.apple.Health",
    "Health": "com.apple.Health",
    "钱包": "com.apple.Passbook",
    "Wallet": "com.apple.Passbook",
    "音乐": "com.apple.Music",
    "Music": "com.apple.Music",
    "播客": "com.apple.podcasts",
    "Podcasts": "com.apple.podcasts",
    "文件": "com.apple.DocumentsApp",
    "Files": "com.apple.DocumentsApp",
    "FaceTime": "com.apple.facetime",
    "天气": "com.apple.weather",
    "Weather": "com.apple.weather",
    "指南针": "com.apple.compass",
    "Compass": "com.apple.compass",
    "计算器": "com.apple.calculator",
    "Calculator": "com.apple.calculator",
    "提醒事项": "com.apple.reminders",
    "Reminders": "com.apple.reminders",
    "快捷指令": "is.workflow.my.app",
    "Shortcuts": "is.workflow.my.app",
    "TestFlight": "com.apple.TestFlight",

    # === 海外 - 社交通讯 ===
    "Telegram": "ph.telegra.Telegraph",
    "WhatsApp": "net.whatsapp.WhatsApp",
    "WhatsApp Business": "net.whatsapp.WhatsApp.SMB",
    "Instagram": "com.burbn.instagram",
    "Twitter": "com.atebits.Tweetie2",
    "X": "com.atebits.Tweetie2",
    "Facebook": "com.facebook.Facebook",
    "Messenger": "com.facebook.Messenger",
    "Signal": "org.whispersystems.signal",
    "Snapchat": "com.toyopagroup.picaboo",
    "Discord": "com.hammerandchisel.discord",
    "Skype": "com.skype.skype",
    "LINE": "jp.naver.line",
    "KakaoTalk": "com.iwilab.KakaoTalk",
    "WeChat": "com.tencent.xin",
    "Viber": "com.viber",
    "Threema": "ch.threema.iapp",
    "Threads": "com.burbn.barcelona",
    "Clubhouse": "com.joinclubhouse.clubhouse",
    "BeReal": "AlexisBarreyworthy.BeReal",
    "Lemon8": "com.bd.nproject",
    "Zalo": "com.vng.zalo",
    "ICQ": "com.icq.iphoneapp",
    "Element": "io.element.ios.app",
    "Wire": "com.wearezeta.zclient.ios",
    "Kik": "com.kik.chat",
    "Badoo": "com.badoo.Badoo",
    "Bumble": "com.mosaic.ios.bumble",
    "Tinder": "com.cardify.tinder",
    "Hinge": "co.hinge.app",
    "OkCupid": "com.okcupid.app",
    "Grindr": "com.grindrapp.iphone",
    "MeetMe": "com.themeetgroup.meetme",

    # === 海外 - 视频/流媒体 ===
    "YouTube": "com.google.ios.youtube",
    "Netflix": "com.netflix.Netflix",
    "Disney+": "com.disney.disneyplus",
    "Amazon Prime Video": "com.amazon.aiv.AIVApp",
    "HBO Max": "com.warnermedia.HBONow",
    "Hulu": "com.hulu.plus",
    "Twitch": "tv.twitch",
    "Vimeo": "com.vimeo",
    "Apple TV": "com.apple.tv",

    # === 海外 - 音乐 ===
    "Spotify": "com.spotify.client",
    "Apple Music": "com.apple.Music",
    "SoundCloud": "com.soundcloud.TouchApp",
    "Pandora": "com.pandora",
    "Deezer": "com.deezer.Deezer",
    "Tidal": "com.aspiro.TIDAL",
    "Shazam": "com.shazam.Shazam",

    # === 海外 - 购物 ===
    "Amazon": "com.amazon.Amazon",
    "Amazon Shopping": "com.amazon.Amazon",
    "eBay": "com.ebay.iphone",
    "Wish": "com.contextlogic.Wish",
    "SHEIN": "com.zzkko.shein",
    "Temu": "com.einnovation.temu",
    "AliExpress": "com.alibaba.iAliexpress",
    "Shopee": "com.beeasy.shopee",
    "Lazada": "com.lazada.MainApp",
    "Etsy": "com.etsy.etsyforios",
    "Walmart": "com.walmart.electronics",
    "Target": "com.target.TargetApp",
    "Costco": "com.costco.app.native",
    "Best Buy": "com.bestbuy.bestbuy",
    "Nike": "com.nike.onenikecommerce",
    "Adidas": "com.adidas.app",
    "ZARA": "com.inditex.zara",
    "H&M": "com.hm.itmobileapp",
    "UNIQLO": "com.uniqlo.us.catalogue",
    "ASOS": "com.asos.asos",
    "Depop": "com.depop.depop",
    "Poshmark": "com.poshmark.PoshmarkInc",
    "StockX": "com.stockx.stockx",
    "GOAT": "com.airgoat.goat",
    "Farfetch": "com.farfetch.farfetch",
    "Myntra": "com.myntra.Myntra",
    "Flipkart": "com.flipkart.flipkart",
    "Daraz": "com.daraz.android",
    "Noon": "com.noon.buyerapp",
    "Namshi": "com.namshi.mobile",
    "Ozon": "ru.ozon.retail",
    "Wildberries": "com.wildberries.ru",
    "Coupang": "com.coupang.Coupang",
    "11Street": "com.elevenstreet.iphone",
    "Gmarket": "com.ebay.gmarket",

    # === 海外 - 外卖 ===
    "Uber Eats": "com.ubercab.UberEats",
    "DoorDash": "com.doordash.DriverApp",
    "Grubhub": "com.grubhub.iphoneapp",
    "Postmates": "com.postmates.Postmates",
    "Deliveroo": "com.deliveroo.orderapp",
    "Just Eat": "com.justeat.app.consumer",
    "Foodpanda": "com.global.foodpanda.ios",
    "Swiggy": "in.swiggy.ios.consumer",
    "Zomato": "com.application.zomato",
    "iFood": "br.com.brainweb.ifood",
    "Rappi": "com.grability.rappi",
    "Wolt": "com.wolt.WoltApp",
    "Glovo": "com.glovo.courier",
    "Menulog": "com.menulog.m",
    "SkipTheDishes": "com.skipthedishes.SkipTheDishes",
    "Instacart": "com.instacart.client",

    # === 海外 - 出行/网约车 ===
    "Uber": "com.ubercab.UberClient",
    "Lyft": "com.zimride.instant",
    "Grab": "com.grabtaxi.passenger",
    "Bolt": "ee.mtakso.client",
    "Careem": "com.careem.acma",
    "Ola": "com.olacabs.customer",
    "DiDi Global": "com.xiaojukeji.didi.global",
    "FREE NOW": "taxi.android.client",
    "Cabify": "com.cabify.rider",
    "Yandex Go": "ru.yandex.taxi",
    "InDriver": "sinet.startup.inDriver",
    "Curb": "com.ridecharge.TaxiMagic",
    "Via": "com.via.rider",

    # === 海外 - 工具/效率 ===
    "Google": "com.google.GoogleMobile",
    "Chrome": "com.google.chrome.ios",
    "Gmail": "com.google.Gmail",
    "Google Maps": "com.google.Maps",
    "Google Drive": "com.google.Drive",
    "Google Docs": "com.google.Docs",
    "Google Photos": "com.google.photos",
    "Google Translate": "com.google.Translate",
    "Microsoft Outlook": "com.microsoft.Office.Outlook",
    "Microsoft Teams": "com.microsoft.skype.teams",
    "Microsoft Word": "com.microsoft.Office.Word",
    "Microsoft Excel": "com.microsoft.Office.Excel",
    "OneDrive": "com.microsoft.skydrive",
    "Notion": "notion.id",
    "Slack": "com.tinyspeck.chatlyio",
    "Zoom": "us.zoom.videomeetings",
    "Trello": "com.fogcreek.trello",
    "Evernote": "com.evernote",
    "1Password": "com.agilebits.onepassword-ios",
    "Dropbox": "com.getdropbox.Dropbox",
    "Firefox": "org.mozilla.ios.Firefox",
    "Opera": "com.opera.OperaTouch",
    "Edge": "com.microsoft.msedge",
    "Brave": "com.brave.ios.browser",
    "Bear": "net.shinyfrog.bear-iOS",
    "Todoist": "com.todoist.ios",
    "Canva": "com.canva.CanvaEditor",

    # === 海外 - 社区/新闻 ===
    "Reddit": "com.reddit.Reddit",
    "Pinterest": "pinterest",
    "Quora": "com.quora.app.mobile",
    "Medium": "com.medium.reader",
    "Flipboard": "com.flipboard.flipboard-ipad",
    "BBC News": "uk.co.bbc.news",
    "CNN": "com.cnn.iphone",
    "The New York Times": "com.nytimes.NYTimes",
    "Reuters": "com.thomsonreuters.reuters",

    # === 海外 - 金融 ===
    "PayPal": "com.yourcompany.PPClient",
    "Venmo": "net.kortina.labs.Venmo",
    "Cash App": "com.squareup.cash",
    "Revolut": "com.revolut.revolut",
    "Wise": "com.transferwise.TransferWise",
    "Robinhood": "com.robinhood.release.Robinhood",
    "Coinbase": "com.coinbase.Coinbase",
    "Binance": "com.czzhao.binance",
    "Crypto.com": "co.mona.finance",

    # === 海外 - 健身/健康 ===
    "Strava": "com.strava.stravaride",
    "Nike Run Club": "com.nike.nikeplus-gps",
    "MyFitnessPal": "com.myfitnesspal.mfp",
    "Headspace": "com.getsomeheadspace.iOS",
    "Calm": "com.calm.CalmRadio",
    "Peloton": "com.onepeloton.qpns",

    # === 海外 - 旅行 ===
    "Airbnb": "com.airbnb.app",
    "Booking.com": "com.booking.BookingApp",
    "Expedia": "com.expedia.app.expedition",
    "TripAdvisor": "com.tripadvisor.LocalPicks",
    "Google Flights": "com.google.GoogleMobile",
    "Skyscanner": "net.skyscanner.iphone",

    # === 日韩 ===
    "Naver": "com.nhn.NSearchApp",
    "Coupang": "com.coupang.Coupang",
    "Yahoo Japan": "jp.co.yahoo.ipn.appli.search",
    "PayPay": "jp.ne.paypay.ios.app",
    "Mercari": "com.kouzoh.mercari",

    # === 中国区 - 房产/本地生活 ===
    "贝壳找房": "com.lianjia.beike",
    "链家": "com.homelink.link",
    "安居客": "com.anjuke.iphone",
    "58同城": "com.wuba.zhuanzhuan",
    "赶集网": "com.ganji.gj",
    "自如": "com.ziroom.ziroomcustomer",
    "转转": "com.wuba.zhuanzhuan.zz",

    # === 中国区 - 快递/物流 ===
    "菜鸟": "com.cainiao.cnwireless",
    "顺丰速运": "com.sf.activity",
    "圆通速递": "com.yto.express",
    "中通快递": "com.zto.express",
    "韵达快递": "com.yunda.app",
    "快递100": "com.kuaidi100.app",

    # === 中国区 - 汽车 ===
    "懂车帝": "com.ss.iphone.ugc.AutoMobile",
    "汽车之家": "com.autohome.AHCar",
    "易车": "com.bitauto.yiche",

    # === 中国区 - 教育/学习 ===
    "学习强国": "cn.xuexi.ios",
    "作业帮": "com.zuoyebang.zuoyebang",
    "猿辅导": "com.fenbi.ape.apestudent",
    "有道词典": "com.youdao.dict",
    "网易公开课": "com.netease.videoHD",
    "腾讯课堂": "com.tencent.edu",
    "中国大学MOOC": "com.netease.mooc",
    "得到": "com.luojilab.LuoJiFM-IOS",
    "樊登读书": "com.dushu.fandeng",

    # === 中国区 - 摄影/修图 ===
    "美图秀秀": "com.meitu.mtxx",
    "醒图": "com.ss.iphone.ugc.AwemeXingtu",
    "轻颜相机": "com.ss.iphone.ugc.UltraBeauty",
    "B612": "com.linecorp.b612.ios",
    "Faceu激萌": "com.ss.iphone.ugc.Faceu",
    "剪映": "com.ss.iphone.ugc.AwemeLite",
    "InShot": "com.camerasideas.InstaShot",

    # === 中国区 - 政务/生活服务 ===
    "个人所得税": "cn.gov.tax.its",
    "交管12123": "com.tmri.app12123",
    "国家反诈中心": "cn.gov.gafz",
    "健康码": "com.tencent.xin",

    # === 欧美 - 教育 ===
    "Duolingo": "com.duolingo",
    "Khan Academy": "org.khanacademy.khan-academy",
    "Coursera": "org.coursera.coursera",
    "Udemy": "com.udemy.iphone",
    "Quizlet": "com.quizlet.quizlet",
    "Photomath": "com.microblink.PhotoMath",
    "Kahoot!": "no.mobitroll.kahoot",
    "Babbel": "com.babbel.mobile.ios.en",

    # === 欧美 - 摄影/视频编辑 ===
    "VSCO": "co.vsco.vsco",
    "Snapseed": "com.google.Snapseed",
    "Lightroom": "com.adobe.lrmobilephone",
    "PicsArt": "com.picsart.studio",
    "CapCut": "com.lemon.lv",
    "Splice": "com.path36.videomixer",

    # === 欧美 - 阅读/有声书 ===
    "Kindle": "com.amazon.Lassen",
    "Audible": "com.audible.iphone",
    "Wattpad": "com.fivemobile.wattpad",
    "Goodreads": "com.goodreads.Goodreads",
    "Scribd": "com.scribd.iscribd",
    "Blinkist": "com.blinkslabs.blinkist.apple",

    # === 欧美 - 房产 ===
    "Zillow": "com.zillow.ZillowMap",
    "Realtor.com": "com.move.realtor",
    "Redfin": "com.redfin.Redfin",
    "Trulia": "com.trulia.trulia",
    "Rightmove": "com.rightmove.uk",
    "Zoopla": "com.dmgt.zoopla.zooplaapp",

    # === 欧美 - 二手/闲置 ===
    "OfferUp": "com.offerup",
    "Vinted": "com.vinted.ios.vasile",
    "Wallapop": "com.wallapop",
    "Mercado Libre": "com.mercadolibre",
    "Craigslist": "org.craigslist.CraigslistRunner",
    "Nextdoor": "com.nextdoor.android",

    # === 欧美 - 游戏 (Top) ===
    "Roblox": "com.roblox.robloxmobile",
    "PUBG Mobile": "com.tencent.ig",
    "Candy Crush Saga": "com.king.candycrushsaga",
    "Clash of Clans": "com.supercell.magic",
    "Minecraft": "com.mojang.minecraftpe",
    "Among Us": "com.innersloth.amongus",
    "Genshin Impact": "com.miHoYo.GenshinImpact",
    "Fortnite": "com.epicgames.fortnite",
    "Call of Duty Mobile": "com.activision.callofduty.shooter",
    "Pokemon GO": "com.nianticlabs.pokemongo",

    # === 欧美 - 扫描/文档 ===
    "CamScanner": "com.intsig.CamScanner",
    "Adobe Scan": "com.adobe.scan.ios",
    "Microsoft Lens": "com.microsoft.officelens",
    "Genius Scan": "com.thegrizzlylabs.geniusscan.iphone",

    # === 中国区 - 网约车/出行(补充) ===
    "万顺叫车": "com.wsecar.wsjc",
    "首汽约车": "com.ichinait.carpassenger",
    "阳光出行": "com.ygcd.client",
    "及时用车": "com.qianxx.ImmediatelyPassengerPlatform",
    "美团打车": "com.meituan.qcs.c",
    "嘀嗒出行": "com.didapinche.taxi",
    "一喂顺风车": "com.yvzd.YiWeiZD",

    # === 中国区 - 短剧 ===
    "番茄短剧": "com.dragon.read",
    "红果短剧": "com.phoenix.video",
    "河马剧场": "com.cbn.hmjc",
    "星芽短剧": "com.starya.playlet",
    "山海短剧": "com.ShanHaiDuanJu",

    # === 中国区 - 直播/娱乐(补充) ===
    "映客直播": "com.meelive.ingkee",
    "一直播": "YIXIA.YXLiveVideoApp.XKTV",
    "懒人听书": "com.yytingting.iting",

    # === 中国区 - 社交(补充) ===
    "珍爱网": "www.zhenaidefault.com",
    "世纪佳缘": "com.jiayuan.jiayuaniphone",
    "积目": "com.blueberry.Gmu",
    "Uki": "cn.neoclub.uki",
    "他趣": "cn.ishengsheng.xingjiabi",

    # === 中国区 - 生活服务(补充) ===
    "58到家": "com.wuba.wbdaojia",
    "货拉拉": "com.huolala.user",
    "闪送": "com.ishansong.shansong",
    "达达": "com.dada.store",
    "UU跑腿": "com.ishijian.paotui",

    # === 中国区 - 电商(补充) ===
    "当当": "com.dangdang.iphone",
    "蘑菇街": "com.juangua.mogujie",
    "返利": "com.51fanli.fanli",
    "值得买": "com.smzdm.client.ios",
    "识货": "com.hupu.shihuo",

    # === 中国区 - 阅读(补充) ===
    "起点读书": "m.qidian.QDReaderAppStore",
    "掌阅": "com.zhangyue.zyiReader.iReader",
    "书旗小说": "com.shuqicenter.reader",
    "QQ阅读": "com.tencent.qqreaderiphone",
    "七猫免费小说": "com.yueyou.cyreader",

    # === 中国区 - 健康/医疗 ===
    "丁香医生": "cn.dxy.aspirinpro",
    "好大夫": "com.haodf.newPatient",
    "微医": "com.lvxian.guahao",
    "平安好医生": "com.pajk.pajkuser",
    "春雨医生": "com.chunyu.SymptomChecker",
    "叮当快药": "com.ddsy.songyao",
    "美柚": "com.linggan.xiyou",
    "薄荷健康": "com.boohee.food",

    # === 中国区 - 政务(补充) ===
    "国家政务服务": "com.serviceofgovernment",
    "电子社保卡": "com.esscard.esscardapp",

    # === 东南亚 ===
    "Gojek": "com.go-jek.ios",
    "Tokopedia": "com.tokopedia.tkpd",
    "GCash": "com.globe.gcash.ios",
    "Maya": "com.paymaya",
}

_app_cache = None

def _get_app_cache():
    """获取 App 缓存(name→bundle_id)。
    iOS 沙盒禁 in-app App 枚举,按名启动只能靠内置 name→bundle 表。
    scheme 启动不走此表(daemon openDefaultApplicationForURL 由系统解析)。
    运行时 getInstalledApps 若哪天能返回数据(换 entitlement)会自动并入补充。"""
    global _app_cache
    if _app_cache is not None and len(_app_cache.get("name_to_bid", {})) > 0:
        return _app_cache

    # 内置 name→bundle(基础)
    name_to_bid = dict(_BUILTIN_NAME_TO_BID)
    bid_to_scheme = {}

    # 运行时从系统已安装 App 补充(当前沙盒多为空,不影响)
    try:
        apps = oc.get_installed_apps()
        for app in apps:
            try:
                app_name = str(app.get("name", "") or "")
                app_bid = str(app.get("bundle_id", "") or "")
                app_schemes = app.get("schemes", []) or []
                if app_name and app_bid:
                    name_to_bid[app_name] = app_bid
                if app_bid and len(app_schemes) > 0:
                    bid_to_scheme[app_bid] = str(app_schemes[0]) + "://"
            except Exception:
                continue
    except Exception:
        pass

    _app_cache = {"name_to_bid": name_to_bid, "bid_to_scheme": bid_to_scheme}
    return _app_cache


def _looks_like_bundle_id(value: str) -> bool:
    if not value or "." not in value or any(ch.isspace() for ch in value):
        return False
    parts = value.split(".")
    return all(part and all(ch.isalnum() or ch in "-_" for ch in part) for part in parts)


def _resolve_bundle_id(name_or_bid: str, force_name: bool = False) -> str:
    """将 App 名称或 bundle_id 统一解析为 bundle_id"""
    if not name_or_bid:
        return name_or_bid
    name_or_bid = str(name_or_bid).strip()
    if not force_name and _looks_like_bundle_id(name_or_bid):
        return name_or_bid
    cache = _get_app_cache()
    known_bids = set(cache["name_to_bid"].values())
    if name_or_bid in known_bids:
        return name_or_bid
    bid = cache["name_to_bid"].get(name_or_bid)
    if bid:
        return bid
    for app_name, b in cache["name_to_bid"].items():
        if name_or_bid in app_name or app_name in name_or_bid:
            return b
    return name_or_bid


def app_start(bundle_id: str = None, scheme: str = None, name: str = None,
              arguments: typing.List[str] = None, environment: typing.Dict[str, str] = None):
    """
    启动App。支持三种方式：
    - app_start("微信")                    # 通过 App 名称
    - app_start(bundle_id="com.tencent.xin")  # 通过 bundle_id
    - app_start(scheme="weixin://")           # 通过 URL Scheme
    """
    # 兼容：第一个参数可以是名称或 bundle_id
    if bundle_id and not scheme and not name:
        bundle_id = _resolve_bundle_id(bundle_id)

    # 方式1：URL Scheme —— 走 daemon _XCT_openDefaultApplicationForURL,系统自己解析 scheme,直接前台不自跳。
    if scheme:
        try:
            return bool(oc.start_scheme(scheme))
        except Exception as e:
            print(str(e))
            return False

    # 方式2：App 名称 → 查找 bundle_id
    if name and not bundle_id:
        bundle_id = _resolve_bundle_id(name, force_name=True)
        if not bundle_id:
            print(f"未找到名为「{name}」的 App，请检查名称或使用 bundle_id")
            return False

    if not bundle_id:
        return False

    launch_arguments = arguments or []
    launch_environment = environment or {}

    # 方式3：无附加参数时走 Node 通道快速启动
    if not launch_arguments and not launch_environment:
        try:
            if oc.launch_app(bundle_id):
                time.sleep(0.5)
                return True
        except Exception as e:
            print(f"launch_app 失败: {e}")

    # 方式4：WDA 回退
    try:
        if client:
            return client.app_start(bundle_id, launch_arguments, launch_environment)
    except Exception as e:
        print(f"WDA app_start 失败: {e}")

    return False


def app_list():
    """获取所有已安装 App 列表"""
    try:
        return oc.get_installed_apps()
    except Exception:
        pass
    # WDA 回退
    try:
        if client:
            return client.app_list()
    except Exception:
        pass
    return []


def scheme_start(scheme: str):
    # 走 daemon _XCT_openDefaultApplicationForURL(同 app_start scheme 路径,直接前台不自跳)
    try:
        return bool(oc.start_scheme(scheme))
    except Exception as e:
        print(str(e))
        return False


def get_app_scheme(bundle_id: str = None, name: str = None) -> str:
    """获取 App 的 URL Scheme"""
    cache = _get_app_cache()
    if name and not bundle_id:
        bundle_id = cache["name_to_bid"].get(name)
    if bundle_id:
        return cache["bid_to_scheme"].get(bundle_id, "")
    return ""


def app_stop(bundle_id: str):
    bundle_id = _resolve_bundle_id(bundle_id)
    try:
        client.app_terminate(bundle_id)
        return True
    except Exception as e:
        print(str(e))
        return None


def restart_wda(wda_package: str = "com.ascript.webdriveragentrunner.xctrunner"):
    app_start(oc.get_appBundleID())
    app_stop(wda_package)
    scheme_start("aswda://")
    global client
    client = AppiumClient()


def app_state(bundle_id: str):
    try:
        return client.app_state(bundle_id)
    except Exception as e:
        print(str(e))
        return None


def app_current():
    try:
        return client.app_current()
    except Exception as e:
        print(str(e))
        return None


def deactivate(duration: float):
    return client.deactivate(duration)


def open_url(url: str):
    # 沿用 app_start 的 daemon 路径(_XCT_openDefaultApplicationForURL,系统解析 URL → 默认 App,直接前台不自跳)。
    # 旧的 client.open_url 走会话请求,新通路改走 oc.start_scheme。
    try:
        oc.start_scheme(url)
        return True
    except Exception as e:
        print(str(e))
        return False


def is_locked():
    return client.is_locked()


def lock():
    return client.lock()


def unlock():
    return client.unlock()


def _activate_self_for_clipboard():
    bundle_id = oc.get_appBundleID()
    if not app_start(bundle_id):
        raise RuntimeError("剪贴板操作失败: 无法将 AScript 切到前台")
    time.sleep(0.8)


def set_clipboard(content: str):
    _activate_self_for_clipboard()
    if not oc.set_clipboard(content):
        raise RuntimeError("剪贴板写入失败: iOS 可能拒绝了后台/非活跃进程写入")
    return True


def get_clipboard() -> str:
    _activate_self_for_clipboard()
    return oc.get_clipboard()


def screen_size():
    return client.window_size()


def screen_orientation():
    return client.get_orientation()


def notify(msg: str, title: str = None, _id: str = "9096"):
    if title is None:
        title = R.name()
    oc.notify(msg=msg, title=title, _id=_id)


class KeyValue:
    @staticmethod
    def save(key: str, value, space=None):
        return oc.save_obj(f"{key}", value)

    @staticmethod
    def get(key: str, default=None, space=None):
        res = oc.get_obj(f"{key}")
        if res is None:
            return default
        return res


class Control:
    last_time = 0

    # 默认通讯地址
    _OFFICIAL_URL = "ws://control.ascript.cn:8180/ws/device"

    @staticmethod
    def connect(address: str, timeout: float = 15) -> bool:
        """连接云控服务器（阻塞直到成功或超时）。

        :param address: ws:// 或 wss:// 开头连接自定义通道；纯数字账号连接默认通道
        :param timeout: 超时秒数，默认 15
        :return: True 连接成功，False 超时或失败
        """
        # 判断是自定义 ws 还是默认账号
        addr = str(address).strip()
        if addr.startswith("ws://") or addr.startswith("wss://"):
            url = addr
            account = ""
        else:
            url = Control._OFFICIAL_URL
            account = addr

        # 如果当前已连接或连接中，先断开
        state = oc.ws_state()
        if state != 0:  # 非断开状态
            oc.ws_close()
            # 等待断开完成
            deadline = time.time() + 5
            while oc.ws_state() != 0 and time.time() < deadline:
                time.sleep(0.05)

        # 发起连接
        oc.ws_connect(url, account)

        # 阻塞等待连接结果
        deadline = time.time() + timeout
        while time.time() < deadline:
            s = oc.ws_state()
            if s == 1:   # 已连接
                return True
            if s == 0:   # 连接失败后回到断开状态
                return False
            time.sleep(0.05)

        # 超时，主动断开
        oc.ws_close()
        return False

    @staticmethod
    def disconnect():
        """断开云控连接"""
        if oc.ws_state() != 0:
            oc.ws_close()

    @staticmethod
    def is_connected() -> bool:
        """是否已连接"""
        return oc.ws_state() == 1

    @staticmethod
    def send(msgs: dict):
        t1 = time.time()
        if time.time() - Control.last_time < 0.7:
            return
        if msgs:
            Control.last_time = time.time()
            oc.ws_data(msgs)

    @staticmethod
    def tunner(py_fun):
        utils.control_tunner = py_fun
