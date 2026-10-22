import { RoutingRule } from '../models/RoutingRule.js';
import { Department } from '../models/Department.js';
import { Category } from '../models/Category.js';
import { User } from '../models/User.js';
import { Issue } from '../models/Issue.js';
import { ROLES, ISSUE_STATUS } from '../constants/index.js';
import logger from '../config/logger.js';

/**
 * Finds the least loaded active officer in a given department
 * @param {string|mongoose.Types.ObjectId} departmentId
 * @returns {Promise<User|null>}
 */
export const findLeastLoadedOfficer = async (departmentId) => {
  // Find all active officers assigned to this department
  const officers = await User.find({
    role: ROLES.OFFICER,
    departmentId,
    isActive: true,
  });

  if (!officers || officers.length === 0) {
    // Fallback: check if the department has an active head officer
    const dept = await Department.findById(departmentId).populate('headOfficerId');
    if (dept?.headOfficerId && dept.headOfficerId.isActive) {
      return dept.headOfficerId;
    }
    return null;
  }

  // Count active/open issues currently assigned to each officer
  const officerLoads = await Promise.all(
    officers.map(async (officer) => {
      const activeIssueCount = await Issue.countDocuments({
        assignedOfficerId: officer._id,
        status: {
          $nin: [
            ISSUE_STATUS.RESOLVED,
            ISSUE_STATUS.REJECTED,
            ISSUE_STATUS.MERGED,
          ],
        },
      });
      return { officer, activeIssueCount };
    })
  );

  // Sort by workload ascending (least loaded first)
  officerLoads.sort((a, b) => a.activeIssueCount - b.activeIssueCount);

  logger.debug(
    `Least loaded officer for department ${departmentId}: ${officerLoads[0].officer.name} (Load: ${officerLoads[0].activeIssueCount} active issues)`
  );

  return officerLoads[0].officer;
};

/**
 * Matches RoutingRule by category + ward (fallback: category only) -> department,
 * then auto-assigns to the least-loaded active officer in that department.
 * @param {string|mongoose.Types.ObjectId} categoryId
 * @param {string|mongoose.Types.ObjectId} wardId
 * @returns {Promise<{ departmentId: ObjectId, officer: User|null, rule: RoutingRule|null }>}
 */
export const resolveRoutingAndOfficer = async (categoryId, wardId) => {
  let matchedRule = null;

  // 1. Match by Category + Ward
  if (categoryId && wardId) {
    matchedRule = await RoutingRule.findOne({
      categoryId,
      wardId,
      isActive: true,
    }).sort({ priorityLevel: -1 });
  }

  // 2. Fallback: Match by Category only (wardId is null or wildcard)
  if (!matchedRule && categoryId) {
    matchedRule = await RoutingRule.findOne({
      categoryId,
      wardId: null,
      isActive: true,
    }).sort({ priorityLevel: -1 });
  }

  let departmentId = matchedRule ? matchedRule.departmentId : null;

  // 3. Fallback: Default department from Category
  if (!departmentId && categoryId) {
    const category = await Category.findById(categoryId);
    departmentId = category?.departmentId || null;
  }

  if (!departmentId) {
    logger.warn(`Could not resolve department for Category: ${categoryId}, Ward: ${wardId}`);
    return { departmentId: null, officer: null, rule: matchedRule };
  }

  // 4. Auto-assign to least-loaded active officer in that department
  const leastLoadedOfficer = await findLeastLoadedOfficer(departmentId);

  return {
    departmentId,
    officer: leastLoadedOfficer,
    rule: matchedRule,
  };
};

export default {
  findLeastLoadedOfficer,
  resolveRoutingAndOfficer,
};
