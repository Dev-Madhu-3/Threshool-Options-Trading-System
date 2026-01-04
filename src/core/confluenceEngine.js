// // src/core/confluenceEngine.js
// const { PrismaClient } = require("@prisma/client");
// const ivExpansionTheory = require("../theories/ivExpansionTheory");
// const oiCompressionTheory = require("../theories/oiCompressionTheory");
// const premiumAbsorptionTheory = require("../theories/premiumAbsorptionTheory");
// const strikeMagnetTheory = require("../theories/strikeMagnetTheory");
// const { publishToRedis } = require("../config/redis");

// const prisma = new PrismaClient();

// /**
//  * Confluence Engine with Conditional Logic
//  * Combines multiple theories using conditional reinforcement, not simple addition
//  */
// class ConfluenceEngine {
//   constructor() {
//     this.theories = [
//       ivExpansionTheory,
//       oiCompressionTheory,
//       premiumAbsorptionTheory,
//       strikeMagnetTheory,
//     ];
//   }

//   /**
//    * Analyze option chain data and combine theory scores with conditional logic
//    * @param {Object} snapshot - Market snapshot
//    * @param {Object} regime - Current market regime
//    * @returns {Object} Confluence analysis result
//    */
//   async analyze(snapshot, regime) {
//     try {
//       // Run all theories
//       const theoryResults = [];
//       for (const theory of this.theories) {
//         const result = await theory.analyze(snapshot, regime);
//         theoryResults.push({
//           name: theory.name,
//           type: theory.type,
//           ...result,
//         });
//       }

//       // Filter valid theories
//       const validTheories = theoryResults.filter((theory) => theory.isValid);

//       if (validTheories.length === 0) {
//         const explanation = {
//           reason: "No valid theories for current regime",
//           regime: regime.type,
//           confidence: regime.confidence,
//         };

//         // Store confluence result
//         await this.storeConfluence(
//           snapshot.symbol,
//           0,
//           false,
//           explanation,
//           theoryResults,
//           snapshot.id
//         );

//         return {
//           score: 0,
//           isValid: false,
//           explanation,
//           theories: theoryResults,
//         };
//       }

//       // Apply conditional reinforcement
//       const reinforcedTheories = this.applyConditionalReinforcement(
//         validTheories,
//         regime
//       );

//       // Check for conflicts
//       const conflicts = this.detectConflicts(reinforcedTheories);

//       // Calculate confluence score
//       const confluenceScore = this.calculateConfluenceScore(
//         reinforcedTheories,
//         conflicts
//       );

//       // Generate explanation
//       const explanation = this.generateExplanation(
//         reinforcedTheories,
//         conflicts,
//         confluenceScore
//       );

//       // Store confluence result
//       await this.storeConfluence(
//         snapshot.symbol,
//         confluenceScore,
//         confluenceScore > 50,
//         explanation,
//         theoryResults,
//         snapshot.id
//       );

//       // Publish to Redis
//       await publishToRedis(`confluence:${snapshot.symbol}`, {
//         score: confluenceScore,
//         isValid: confluenceScore > 50,
//         explanation,
//         theories: theoryResults,
//         reinforcedTheories,
//       });

//       return {
//         score: confluenceScore,
//         isValid: confluenceScore > 50,
//         explanation,
//         theories: theoryResults,
//         reinforcedTheories,
//         conflicts,
//       };
//     } catch (error) {
//       console.error("Error in Confluence Engine:", error);

//       const explanation = {
//         reason: "Error in confluence analysis",
//         error: error.message,
//       };

//       // Store error result
//       await this.storeConfluence(
//         snapshot.symbol,
//         0,
//         false,
//         explanation,
//         [],
//         snapshot.id
//       );

//       return {
//         score: 0,
//         isValid: false,
//         explanation,
//         theories: [],
//       };
//     }
//   }

//   /**
//    * Apply conditional reinforcement to theory scores
//    * @param {Array} theories - Array of valid theory results
//    * @param {Object} regime - Current market regime
//    * @returns {Array} Theories with conditional reinforcement applied
//    */
//   applyConditionalReinforcement(theories, regime) {
//     const reinforcedTheories = [...theories];

//     // Find IV expansion theory
//     const ivExpansionTheory = reinforcedTheories.find(
//       (t) => t.type === "ivExpansion"
//     );

//     // Find premium absorption theory
//     const absorptionTheory = reinforcedTheories.find(
//       (t) => t.type === "premiumAbsorption"
//     );

//     // Find OI compression theory
//     const oiCompressionTheory = reinforcedTheories.find(
//       (t) => t.type === "oiCompression"
//     );

//     // Find strike magnet theory
//     const strikeMagnetTheory = reinforcedTheories.find(
//       (t) => t.type === "strikeMagnet"
//     );

//     // Conditional reinforcement rules

//     // Rule 1: If absorption is valid, reinforce gamma burst
//     if (absorptionTheory && absorptionTheory.isValid && oiCompressionTheory) {
//       const reinforcement = 1.3; // 30% reinforcement
//       oiCompressionTheory.score = Math.min(
//         100,
//         oiCompressionTheory.score * reinforcement
//       );
//       oiCompressionTheory.reinforced = true;
//       oiCompressionTheory.reinforcementReason =
//         "Premium absorption confirms OI compression";
//     }

//     // Rule 2: If IV is already high, invalidate IV expansion
//     if (
//       ivExpansionTheory &&
//       regime.type === "highIVTrend" &&
//       regime.confidence > 80
//     ) {
//       ivExpansionTheory.isValid = false;
//       ivExpansionTheory.score = 0;
//       ivExpansionTheory.invalidated = true;
//       ivExpansionTheory.invalidatedReason =
//         "IV already high, expansion unlikely";
//     }

//     // Rule 3: If strike magnet is strong, reinforce directional bias from absorption
//     if (
//       strikeMagnetTheory &&
//       strikeMagnetTheory.score > 70 &&
//       absorptionTheory &&
//       absorptionTheory.isValid
//     ) {
//       const reinforcement = 1.2; // 20% reinforcement
//       absorptionTheory.score = Math.min(
//         100,
//         absorptionTheory.score * reinforcement
//       );
//       absorptionTheory.reinforced = true;
//       absorptionTheory.reinforcementReason =
//         "Strike magnet confirms absorption direction";
//     }

//     // Rule 4: If IV expansion and OI compression are both strong, reduce both (conflict)
//     if (
//       ivExpansionTheory &&
//       ivExpansionTheory.score > 70 &&
//       oiCompressionTheory &&
//       oiCompressionTheory.score > 70
//     ) {
//       const penalty = 0.8; // 20% penalty
//       ivExpansionTheory.score = ivExpansionTheory.score * penalty;
//       oiCompressionTheory.score = oiCompressionTheory.score * penalty;
//       ivExpansionTheory.penaltyApplied = true;
//       ivExpansionTheory.penaltyReason = "Conflict with OI compression";
//       oiCompressionTheory.penaltyApplied = true;
//       oiCompressionTheory.penaltyReason = "Conflict with IV expansion";
//     }

//     // Rule 5: In expiry distortion regime, only strike magnet is valid
//     if (regime.type === "expiryDistortion") {
//       for (const theory of reinforcedTheories) {
//         if (theory.type !== "strikeMagnet") {
//           theory.isValid = false;
//           theory.score = 0;
//           theory.invalidated = true;
//           theory.invalidatedReason = "Invalid in expiry distortion regime";
//         }
//       }
//     }

//     return reinforcedTheories;
//   }

//   /**
//    * Detect conflicts between theories
//    * @param {Array} theories - Array of valid theory results
//    * @returns {Array} Array of conflicts
//    */
//   detectConflicts(theories) {
//     const conflicts = [];

//     // Check for directional bias conflicts
//     const premiumAbsorption = theories.find(
//       (t) => t.type === "premiumAbsorption"
//     );
//     if (premiumAbsorption && premiumAbsorption.explanation.directionalBias) {
//       const bias = premiumAbsorption.explanation.directionalBias;

//       // Check if other theories conflict with this bias
//       for (const theory of theories) {
//         if (
//           theory.type !== "premiumAbsorption" &&
//           theory.explanation.directionalBias
//         ) {
//           if (
//             theory.explanation.directionalBias !== bias &&
//             theory.explanation.directionalBias !== "neutral" &&
//             bias !== "neutral"
//           ) {
//             conflicts.push({
//               type: "directionalBias",
//               theories: [premiumAbsorption.name, theory.name],
//               bias1: bias,
//               bias2: theory.explanation.directionalBias,
//             });
//           }
//         }
//       }
//     }

//     // Check for regime conflicts
//     const ivExpansion = theories.find((t) => t.type === "ivExpansion");
//     const oiCompression = theories.find((t) => t.type === "oiCompression");

//     if (ivExpansion && oiCompression) {
//       // Both theories suggest different timing for IV movement
//       if (ivExpansion.score > 70 && oiCompression.score > 70) {
//         conflicts.push({
//           type: "timing",
//           theories: [ivExpansion.name, oiCompression.name],
//           description:
//             "Both IV expansion and OI compression signals are strong, suggesting conflicting timing",
//         });
//       }
//     }

//     return conflicts;
//   }

//   /**
//    * Calculate confluence score with conditional logic
//    * @param {Array} theories - Array of valid theory results
//    * @param {Array} conflicts - Array of conflicts
//    * @returns {number} Confluence score (0-100)
//    */
//   calculateConfluenceScore(theories, conflicts) {
//     if (theories.length === 0) {
//       return 0;
//     }

//     // Calculate base score as weighted average of theory scores
//     const weights = {
//       ivExpansion: 0.3,
//       oiCompression: 0.3,
//       premiumAbsorption: 0.2,
//       strikeMagnet: 0.2,
//     };

//     let weightedScore = 0;
//     let totalWeight = 0;

//     for (const theory of theories) {
//       const weight = weights[theory.type] || 0.25;
//       weightedScore += theory.score * weight;
//       totalWeight += weight;
//     }

//     let confluenceScore = totalWeight > 0 ? weightedScore / totalWeight : 0;

//     // Apply penalty for conflicts
//     for (const conflict of conflicts) {
//       if (conflict.type === "directionalBias") {
//         confluenceScore -= 15; // Penalty for directional bias conflicts
//       } else if (conflict.type === "timing") {
//         confluenceScore -= 10; // Penalty for timing conflicts
//       }
//     }

//     // Apply bonus for confluence (multiple theories agreeing)
//     if (theories.length >= 3) {
//       confluenceScore += 10; // Bonus for strong confluence
//     } else if (theories.length >= 2) {
//       confluenceScore += 5; // Bonus for moderate confluence
//     }

//     // Apply bonus for reinforcement
//     let reinforcementBonus = 0;
//     for (const theory of theories) {
//       if (theory.reinforced) {
//         reinforcementBonus += 5;
//       }
//     }

//     confluenceScore += reinforcementBonus;

//     // Cap at 100
//     return Math.min(100, Math.max(0, confluenceScore));
//   }

//   /**
//    * Generate explanation for confluence score
//    * @param {Array} theories - Array of valid theory results
//    * @param {Array} conflicts - Array of conflicts
//    * @param {number} score - Confluence score
//    * @returns {Object} Explanation object
//    */
//   generateExplanation(theories, conflicts, score) {
//     // Determine overall directional bias
//     let overallBias = "neutral";
//     let biasVotes = { bullish: 0, bearish: 0, neutral: 0 };

//     for (const theory of theories) {
//       if (theory.explanation.directionalBias) {
//         biasVotes[theory.explanation.directionalBias]++;
//       }
//     }

//     if (
//       biasVotes.bullish > biasVotes.bearish &&
//       biasVotes.bullish > biasVotes.neutral
//     ) {
//       overallBias = "bullish";
//     } else if (
//       biasVotes.bearish > biasVotes.bullish &&
//       biasVotes.bearish > biasVotes.neutral
//     ) {
//       overallBias = "bearish";
//     }

//     // Determine strength
//     let strength = "weak";
//     if (score > 70) {
//       strength = "strong";
//     } else if (score > 50) {
//       strength = "moderate";
//     }

//     // Identify reinforcements and conflicts
//     const reinforcements = theories.filter((t) => t.reinforced);
//     const invalidated = theories.filter((t) => t.invalidated);

//     const explanation = {
//       score,
//       strength,
//       overallBias,
//       theories: theories.map((t) => ({
//         name: t.name,
//         score: t.score,
//         conclusion: t.explanation.conclusion,
//         reinforced: t.reinforced || false,
//         reinforcementReason: t.reinforcementReason || null,
//         invalidated: t.invalidated || false,
//         invalidatedReason: t.invalidatedReason || null,
//       })),
//       reinforcements: reinforcements.map((t) => ({
//         theory: t.name,
//         reason: t.reinforcementReason,
//       })),
//       invalidated: invalidated.map((t) => ({
//         theory: t.name,
//         reason: t.invalidatedReason,
//       })),
//       conflicts: conflicts.map((c) => ({
//         type: c.type,
//         description:
//           c.description || `Conflict between ${c.theories.join(" and ")}`,
//       })),
//       conclusion: `${strength} confluence with ${overallBias} bias`,
//     };

//     return explanation;
//   }

//   /**
//    * Store confluence result in database
//    * @param {string} symbol - Symbol
//    * @param {number} score - Confluence score
//    * @param {boolean} isValid - Whether the confluence is valid
//    * @param {Object} explanation - Confluence explanation
//    * @param {Array} theories - Theory results
//    * @param {string} snapshotId - Snapshot ID
//    */
//   async storeConfluence(
//     symbol,
//     score,
//     isValid,
//     explanation,
//     theories,
//     snapshotId
//   ) {
//     try {
//       await prisma.confluence.create({
//         data: {
//           symbol,
//           timestamp: new Date(),
//           score,
//           isValid,
//           explanation,
//           theories,
//           snapshotId,
//         },
//       });
//     } catch (error) {
//       console.error("Error storing confluence result:", error);
//     }
//   }
  
// }

// module.exports = new ConfluenceEngine();


// src/core/confluenceEngine.js (updated with dissonance score)

/**
 * Calculate confluence score with dissonance detection
 */
function calculateConfluenceScore(theories, conflicts) {
  if (theories.length === 0) {
    return {
      score: 0,
      dissonanceScore: 0,
      dissonanceFactors: []
    };
  }
  
  // Calculate base score as weighted average of theory scores
  const weights = {
    ivExpansion: 0.3,
    oiCompression: 0.3,
    premiumAbsorption: 0.2,
    strikeMagnet: 0.2
  };
  
  let weightedScore = 0;
  let totalWeight = 0;
  
  for (const theory of theories) {
    const weight = weights[theory.type] || 0.25;
    weightedScore += theory.score * weight;
    totalWeight += weight;
  }
  
  let confluenceScore = totalWeight > 0 ? weightedScore / totalWeight : 0;
  
  // Calculate dissonance score
  const dissonanceFactors = this.calculateDissonanceFactors(theories);
  const dissonanceScore = this.calculateDissonanceScore(dissonanceFactors);
  
  // Apply dissonance penalty
  if (dissonanceScore > 0.7) {
    confluenceScore *= (1 - dissonanceScore * 0.5); // Up to 50% penalty
  }
  
  // Apply bonus for confluence (multiple theories agreeing)
  if (theories.length >= 3) {
    confluenceScore += 10;
  } else if (theories.length >= 2) {
    confluenceScore += 5;
  }
  
  // Cap at 100
  confluenceScore = Math.min(100, Math.max(0, confluenceScore));
  
  return {
    score: confluenceScore,
    dissonanceScore,
    dissonanceFactors
  };
}

/**
 * Calculate dissonance factors
 * @param {Array} theories - Array of theory results
 * @returns {Array} Array of dissonance factors
 */
function calculateDissonanceFactors(theories) {
  const dissonanceFactors = [];
  
  // Check for IV expansion + falling liquidity
  const ivExpansion = theories.find(t => t.type === 'ivExpansion');
  if (ivExpansion && ivExpansion.isValid) {
    // Get current liquidity from the snapshot (would need to be passed in)
    // For now, we'll use a placeholder
    const liquidityLevel = 0.5; // Placeholder
    
    if (liquidityLevel < 0.3) {
      dissonanceFactors.push({
        type: 'IV_EXPANSION_FALLING_LIQUIDITY',
        severity: 0.8,
        description: 'IV expansion signal with falling liquidity'
      });
    }
  }
  
  // Check for absorption + rising spreads
  const absorption = theories.find(t => t.type === 'premiumAbsorption');
  if (absorption && absorption.isValid) {
    // Get current spread from the snapshot (would need to be passed in)
    // For now, we'll use a placeholder
    const spreadLevel = 0.5; // Placeholder
    
    if (spreadLevel > 0.7) {
      dissonanceFactors.push({
        type: 'ABSORPTION_RISING_SPREADS',
        severity: 0.7,
        description: 'Premium absorption signal with rising spreads'
      });
    }
  }
  
  // Check for gamma signal + regime instability
  const oiCompression = theories.find(t => t.type === 'oiCompression');
  if (oiCompression && oiCompression.isValid) {
    // Get regime confidence (would need to be passed in)
    // For now, we'll use a placeholder
    const regimeConfidence = 0.5; // Placeholder
    
    if (regimeConfidence < 0.5) {
      dissonanceFactors.push({
        type: 'GAMMA_REGIME_INSTABILITY',
        severity: 0.6,
        description: 'Gamma compression signal with unstable regime'
      });
    }
  }
  
  return dissonanceFactors;
}

/**
 * Calculate dissonance score from factors
 * @param {Array} dissonanceFactors - Array of dissonance factors
 * @returns {number} Dissonance score (0-1)
 */
function calculateDissonanceScore(dissonanceFactors) {
  if (dissonanceFactors.length === 0) {
    return 0;
  }
  
  // Calculate weighted average of severity
  const totalSeverity = dissonanceFactors.reduce((sum, factor) => sum + factor.severity, 0);
  const averageSeverity = totalSeverity / dissonanceFactors.length;
  
  // Apply non-linear scaling to make high severity more significant
  return Math.pow(averageSeverity, 1.5);
}

/**
 * Should reject trade based on dissonance
 * @param {Object} confluenceResult - Confluence result
 * @returns {boolean} True if trade should be rejected
 */
function shouldRejectDueToDissonance(confluenceResult) {
  const { score, dissonanceScore, dissonanceFactors } = confluenceResult;
  
  // Reject if dissonance is high regardless of confluence score
  if (dissonanceScore > 0.8) {
    return true;
  }
  
  // Reject if confluence is moderate but dissonance is significant
  if (score < 70 && dissonanceScore > 0.6) {
    return true;
  }
  
  // Reject if there are multiple high-severity dissonance factors
  const highSeverityFactors = dissonanceFactors.filter(f => f.severity > 0.7);
  if (highSeverityFactors.length >= 2) {
    return true;
  }
  
  return false;
}