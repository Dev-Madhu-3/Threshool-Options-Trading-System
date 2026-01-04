Automated Options Trading System
A production-ready automated options trading system that uses only options data for decision-making, without relying on index price for directional prediction.

Features
Modular Architecture: Each component is independent, testable, and replaceable
Theory-Based Decision Engine: Implements multiple practical options theories
Regime Detection: Classifies market conditions to gate theory applicability
Confluence Engine: Combines compatible theories and penalizes conflicts
Dynamic Risk-Reward: Calculates risk and reward based on options-specific factors
Comprehensive Exit Logic: Exits based on edge exhaustion, not just price
Full Logging: Every decision, reason, and outcome is logged for analysis
Research-Grade: Designed for backtesting and future AI/ML integration
Architecture
The system follows a modular pipeline:

Data Ingestion → Normalization → Regime Detection → Feature Engineering → Theory Modules → Confluence Engine → Trade Qualification → Strike Selection → Risk & Reward Engine → Execution Engine → Monitoring & Exit Engine → Logging & Storage
Theory Modules
The system implements four core theory modules:

IV Expansion Theory: Detects when implied volatility is likely to expand
OI Compression Theory: Detects when OI compression is likely to lead to a gamma burst
Premium Absorption Theory: Detects when premium absorption indicates directional bias
Strike Magnet Theory: Detects when certain strikes act as magnets for price
Regime Detection
The system detects five market regimes:

Compression: IV decreasing, OI increasing
Expansion: IV increasing, OI decreasing
High-IV Trend: IV in high percentile and trending up
IV Exhaustion/Crush: IV at extreme high levels and starting to decline
Expiry Distortion: Skew and liquidity distortions near expiry
Installation
Prerequisites
Node.js 18+
PostgreSQL
Redis
Docker (optional)
Setup
Clone the repository:
git clone https://github.com/yourusername/options-trading-system.gitcd options-trading-system
Install dependencies:
npm install
Set up environment variables:
cp .env.example .env# Edit .env with your configuration
Set up the database:
npm run db:migrate
Start the application:
npm start
Docker Setup
Build and start with Docker Compose:
docker-compose up -d
Configuration
The system can be configured through environment variables:

DATABASE_URL: PostgreSQL connection string
REDIS_URL: Redis connection string
TRADING_SYMBOLS: Comma-separated list of symbols to trade
DATA_PROVIDER_API_KEY: API key for options data provider
DATA_FETCH_INTERVAL: Interval for fetching data (ms)
PROCESSING_INTERVAL: Interval for processing trades (ms)
API Endpoints
Trades
GET /api/trades: Get all trades
GET /api/trades/:id: Get trade by ID
POST /api/trades/:id/close: Close a trade
POST /api/trades/:id/cancel: Cancel a trade
Analytics
GET /api/analytics/statistics: Get trading statistics
GET /api/analytics/theories: Get theory performance
GET /api/analytics/regimes: Get regime statistics
Settings
GET /api/settings: Get current settings
POST /api/settings: Update settings
WebSocket Events
option-chain: Real-time option chain updates
analysis: Real-time analysis results
trade: Trade execution events
Contributing
Fork the repository
Create a feature branch
Make your changes
Add tests
Submit a pull request
License
This project is licensed under the MIT License.
