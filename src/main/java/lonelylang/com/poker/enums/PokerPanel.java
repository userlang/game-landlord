package lonelylang.com.poker.enums;

/**
 * 扑克牌等级
 */
public enum PokerPanel {

    PANEL_3(3,"3", '3'),
    PANEL_4(4,"4",'4'),
    PANEL_5(5,"5",'5'),
    PANEL_6(6,"6",'6'),
    PANEL_7(7,"7",'7'),
    PANEL_8(8,"8",'8'),
    PANEL_9(9,"9",'9'),
    PANEL_10(10,"10",'T'),
    PANEL_11(11,"J",'J'),
    PANEL_12(12,"Q",'Q'),
    PANEL_13(13,"K",'K'),
    PANEL_14(14,"A",'A'),
    PANEL_15(15,"2",'2'),
    PANEL_SMALL_KING(16,"S",'S'),
    PANEL_BIG_KING(17,"B",'B');

    PokerPanel(int id, String name,Character alias) {
        this.id = id;
        this.name = name;
        this.alias=alias;
    }

    private int id;
    private String name;

    private Character alias;//别名


    public void setId(int id) {
        this.id = id;
    }

    public void setName(String name) {
        this.name = name;
    }

    public int getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public Character getAlias() {
        return alias;
    }

    public void setAlias(Character alias) {
        this.alias = alias;
    }
}
