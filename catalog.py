"""Starter lists. Global ticker lookup is independent of these lists."""
GROUPS = {
  "US Markets": [
    "^GSPC",
    "^IXIC",
    "^DJI",
    "^RUT",
    "^VIX",
    "MSFT",
    "NVDA",
    "AAPL",
    "GOOGL",
    "AMZN",
    "TSLA",
    "META",
    "BRK-B",
    "AMD",
    "JPM",
    "NFLX",
    "AVGO",
    "ORCL"
  ],
  "Europe Markets": [
    "^FTSE",
    "^GDAXI",
    "^FCHI",
    "^STOXX50E",
    "^IBEX",
    "^SSMI",
    "FTSEMIB.MI",
    "SAP.DE",
    "SHEL.L",
    "ASML.AS",
    "MC.PA",
    "HSBA.L",
    "NESN.SW"
  ],
  "Asia Markets": [
    "^NSEI",
    "^BSESN",
    "^N225",
    "^HSI",
    "000001.SS",
    "^KS11",
    "^TWII",
    "^STI",
    "^JKSE",
    "^KLSE",
    "RELIANCE.NS",
    "TCS.NS",
    "INFY.NS",
    "HDFCBANK.NS",
    "7203.T",
    "0700.HK",
    "005930.KS"
  ],
  "Other Markets": [
    "^GSPTSE",
    "^BVSP",
    "^MXX",
    "^AXJO",
    "^NZ50",
    "^TA125.TA",
    "^CASE30",
    "XU100.IS",
    "BHP.AX",
    "RY.TO",
    "NPN.JO",
    "2222.SR"
  ],
  "Cryptocurrencies": [
    "BTC-USD",
    "ETH-USD",
    "SOL-USD",
    "XRP-USD",
    "BNB-USD",
    "ADA-USD",
    "DOGE-USD",
    "USDT-USD",
    "AVAX-USD",
    "LINK-USD",
    "DOT-USD",
    "LTC-USD"
  ],
  "Rates": [
    "^IRX",
    "^FVX",
    "^TNX",
    "^TYX",
    "ZT=F",
    "ZF=F",
    "ZN=F",
    "ZB=F",
    "SR3=F"
  ],
  "Commodities": [
    "GC=F",
    "SI=F",
    "HG=F",
    "CL=F",
    "BZ=F",
    "NG=F",
    "PL=F",
    "PA=F",
    "ZW=F",
    "ZC=F",
    "ZS=F",
    "KC=F",
    "SB=F"
  ],
  "Currencies": [
    "EURUSD=X",
    "GBPUSD=X",
    "JPY=X",
    "INR=X",
    "AUDUSD=X",
    "CAD=X",
    "CHF=X",
    "CNY=X",
    "HKD=X",
    "SGD=X",
    "NZDUSD=X",
    "BRL=X",
    "MXN=X",
    "ZAR=X",
    "KRW=X",
    "DX-Y.NYB"
  ]
}
TOPICS = {
  "India": {
    "Indian Express": "https://indianexpress.com/section/india/feed/",
    "The Hindu": "https://www.thehindu.com/news/national/feeder/default.rss",
    "NDTV": "https://feeds.feedburner.com/ndtvnews-india-news"
  },
  "Regional": {
    "Indian Express · Kolkata": "https://indianexpress.com/section/cities/kolkata/feed/",
    "The Hindu · States": "https://www.thehindu.com/news/national/tamil-nadu/feeder/default.rss",
    "Indian Express · Mumbai": "https://indianexpress.com/section/cities/mumbai/feed/",
    "Times of India · Delhi": "https://timesofindia.indiatimes.com/rssfeeds/-2128838597.cms"
  },
  "Sports": {
    "BBC Sport": "https://feeds.bbci.co.uk/sport/rss.xml",
    "ESPN": "https://www.espn.com/espn/rss/news",
    "Indian Express · Sport": "https://indianexpress.com/section/sports/feed/"
  },
  "Trivial": {
    "UPI · Odd News": "https://rss.upi.com/news/odd_news.rss",
    "NDTV · Offbeat": "https://feeds.feedburner.com/ndtvnews-offbeat-news",
    "Indian Express · Trending": "https://indianexpress.com/section/trending/feed/"
  },
  "Markets": {
    "Bloomberg": "https://feeds.bloomberg.com/markets/news.rss",
    "Economic Times": "https://economictimes.indiatimes.com/rssfeeds/1977021501.cms",
    "CNBC": "https://www.cnbc.com/id/100003114/device/rss/rss.html",
    "MarketWatch": "https://feeds.content.dowjones.io/public/rss/mw_topstories",
    "BBC Business": "https://feeds.bbci.co.uk/news/business/rss.xml"
  },
  "Global": {
    "Times of India": "https://timesofindia.indiatimes.com/rssfeeds/296589292.cms",
    "The Hindu": "https://www.thehindu.com/news/international/feeder/default.rss",
    "BBC": "https://feeds.bbci.co.uk/news/world/rss.xml",
    "Al Jazeera": "https://www.aljazeera.com/xml/rss/all.xml",
    "The Guardian": "https://www.theguardian.com/world/rss"
  },
  "Technology": {
    "Ars Technica": "https://feeds.arstechnica.com/arstechnica/index",
    "TechCrunch": "https://techcrunch.com/feed/"
  }
}
LABELS = {
    "^IRX":"US 13-week bill yield", "^FVX":"US 5-year yield", "^TNX":"US 10-year yield",
    "^TYX":"US 30-year yield", "GC=F":"Gold futures", "SI=F":"Silver futures",
    "CL=F":"WTI crude futures","BZ=F":"Brent futures","HG=F":"Copper futures",
    "BTC-USD":"Bitcoin","ETH-USD":"Ethereum","SOL-USD":"Solana","XRP-USD":"XRP",
    "EURUSD=X":"EUR/USD","JPY=X":"USD/JPY","INR=X":"USD/INR","GBPUSD=X":"GBP/USD",
    "^DJI":"Dow Jones","^RUT":"Russell 2000","^BSESN":"Sensex","^FCHI":"CAC 40",
}
