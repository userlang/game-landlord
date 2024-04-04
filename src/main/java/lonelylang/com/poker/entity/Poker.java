package lonelylang.com.poker.entity;

import lonelylang.com.poker.enums.PokerPanel;
import lonelylang.com.poker.enums.PokerType;

/**
 * 扑克类
 */
public class Poker implements Comparable<Poker>{

    //扑克面板
    private PokerPanel pokerPanel;

    //扑克类型
    private PokerType pokerType;

    public Poker(PokerPanel pokerPanel, PokerType pokerType) {
        this.pokerPanel = pokerPanel;
        this.pokerType = pokerType;
    }

    public Poker() {

    }

    public PokerPanel getPokerPanel() {
        return pokerPanel;
    }

    public void setPokerPanel(PokerPanel pokerPanel) {
        this.pokerPanel = pokerPanel;
    }

    public PokerType getPokerType() {
        return pokerType;
    }

    public void setPokerType(PokerType pokerType) {
        this.pokerType = pokerType;
    }

    @Override
    public int compareTo(Poker o) {
        // 首先比较花色
        int result = this.getPokerType().compareTo(o.getPokerType());
        if (result != 0) {
            return result;
        }
        // 如果花色相同，则比较点数
        return Integer.compare(this.getPokerPanel().getId(), o.getPokerPanel().getId());
    }

    @Override
    public String toString() {
        return "Poker{" +
                "pokerPanel=" + pokerPanel +
                ", pokerType=" + pokerType +
                '}';
    }
}
