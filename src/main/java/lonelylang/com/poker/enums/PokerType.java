package lonelylang.com.poker.enums;

public enum PokerType {



    DIAMOND(1,"♦"),
    SPADE(2,"♠"),
    HEART(3,"♥"),
    CLUB(4," ♣"),
    KING(5," ");

    private  int id;
    private  String name;

    PokerType(int id,String name) {
        this.name = name;
        this.id=id;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public int getId() {
        return id;
    }

    public void setId(int id) {
        this.id = id;
    }
}
