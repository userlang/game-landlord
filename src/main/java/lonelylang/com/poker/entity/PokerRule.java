package lonelylang.com.poker.entity;

import lonelylang.com.poker.enums.RuleType;
import lonelylang.com.poker.helper.PokerHelper;

import java.util.List;

public class PokerRule {

    private int score;// 该组合的分数

    private RuleType ruleType;//出牌规则的类型

    private List<Poker> rulePokers;//该组合包含的扑克牌

    int level;

    public PokerRule( ) {

    }

    public PokerRule(  RuleType ruleType, List<Poker> rulePokers,int level) {
        this.score= PokerHelper.parseScore(ruleType,level);
        this.ruleType = ruleType;
        this.rulePokers = rulePokers;
        this.level=level;
    }

    public int getScore() {
        return score;
    }

    public void setScore(int score) {
        this.score = score;
    }

    public RuleType getRuleType() {
        return ruleType;
    }

    public void setRuleType(RuleType ruleType) {
        this.ruleType = ruleType;
    }

    public List<Poker> getRulePokers() {
        return rulePokers;
    }

    public void setRulePokers(List<Poker> rulePokers) {
        this.rulePokers = rulePokers;
    }

    public int getLevel() {
        return level;
    }

    public void setLevel(int level) {
        this.level = level;
    }
}
